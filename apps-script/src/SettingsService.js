/**
 * Numi - Dashboard settings (accounts, categories, budgets, config status)
 *
 * Owner-editable master data that the AI and validators use. Every function requires
 * a dashboard session token. Rows are never deleted: deactivate instead, because old
 * transactions keep referring to their IDs. Secrets (Script Properties) are reported
 * as set/missing only; their values never leave the server.
 */

const ACCOUNT_TYPES = ['bank', 'cash', 'credit_card', 'ewallet', 'investment', 'other'];
const CATEGORY_TYPES = ['expense', 'income'];
const SETTINGS_LIMITS = { name: 60, institution: 60, aliases: 400, keywords: 600, notes: 300 };
const PERIOD_SETTING_DESCRIPTIONS = {
  period_mode: 'Mode periode monitoring: monthly atau payday',
  payday_day: 'Tanggal gajian (1-31) untuk mode payday'
};

function _setDeps() {
  const g = (name, file, pick) => {
    if (typeof globalThis !== 'undefined' && typeof globalThis[name] !== 'undefined') return globalThis[name];
    const mod = require(file);
    return pick ? mod[pick] : mod;
  };
  return {
    auth: (typeof DashboardAuth !== 'undefined') ? DashboardAuth : g('DashboardAuth', './DashboardAuth.js', 'DashboardAuth'),
    config: (typeof Config !== 'undefined') ? Config : g('Config', './Config.js', 'Config'),
    utils: (typeof Utils !== 'undefined') ? Utils : g('Utils', './Utils.js'),
    repos: SettingsService.repos || ((typeof Repositories !== 'undefined') ? Repositories : require('./Repositories.js').Repositories),
    notifications: SettingsService.notifications || ((typeof NotificationService !== 'undefined') ? NotificationService : require('./NotificationService.js').NotificationService)
  };
}

class SettingsError extends Error {
  constructor(message) {
    super(`INVALID_SETTINGS: ${message}`);
  }
}

function _text(value, max) {
  return String(value === undefined || value === null ? '' : value).trim().slice(0, max);
}

function _list(value, max) {
  const raw = Array.isArray(value) ? value.join(',') : String(value === undefined || value === null ? '' : value);
  const items = raw.split(',').map(v => v.trim()).filter(Boolean);
  const unique = items.filter((v, i) => items.findIndex(x => x.toLowerCase() === v.toLowerCase()) === i);
  return unique.join(', ').slice(0, max);
}

function _bool(value) {
  return value === true || String(value).toUpperCase() === 'TRUE';
}

/** Account/card numbers must never be stored (AGENTS.md §4). */
function _assertNoLongNumbers(fields) {
  Object.keys(fields).forEach(label => {
    if (/\d{8,}/.test(String(fields[label] || '').replace(/[\s-]/g, ''))) {
      throw new SettingsError(`${label} tidak boleh berisi nomor rekening/kartu (deret angka panjang).`);
    }
  });
}

const CARD_COLUMNS = ['statement_day', 'due_day', 'opening_balance'];

/**
 * Credit-card bill settings from an account form. Only credit cards keep them; on any
 * other type they are cleared (when set). A field the caller did not send is left alone.
 * @returns {Object} the columns to write (possibly none)
 */
function _cardFields(input, type, existing) {
  const out = {};
  if (type !== 'credit_card') {
    CARD_COLUMNS.forEach(k => { if (existing && String(existing[k] || '') !== '') out[k] = ''; });
    return out;
  }
  const strict = (v, label, max) => {
    const raw = String(v).trim();
    if (raw === '') return '';
    if (!/^\d+$/.test(raw) || Number(raw) < 1 || Number(raw) > max) throw new SettingsError(`${label} harus angka bulat 1 sampai ${max}.`);
    return Number(raw);
  };
  if (input.statement_day !== undefined) out.statement_day = strict(input.statement_day, 'Tanggal cetak tagihan', 31);
  if (input.due_day !== undefined) out.due_day = strict(input.due_day, 'Tanggal jatuh tempo', 31);
  if (input.opening_balance !== undefined) {
    const raw = String(input.opening_balance).trim();
    if (raw === '') out.opening_balance = '';
    else if (!/^\d{1,11}$/.test(raw) || Number(raw) > 10000000000) throw new SettingsError('Utang awal kartu harus angka rupiah bulat, 0 sampai 10.000.000.000.');
    else out.opening_balance = Number(raw);
  }
  const statement = out.statement_day !== undefined ? out.statement_day : (existing && existing.statement_day);
  const due = out.due_day !== undefined ? out.due_day : (existing && existing.due_day);
  if (String(due || '') !== '' && String(statement || '') === '') {
    throw new SettingsError('Isi tanggal cetak tagihan dulu sebelum tanggal jatuh tempo.');
  }
  return out;
}

function _withLock(fn) {
  if (typeof LockService === 'undefined') return fn();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) throw new Error('BUSY: Data sedang diubah, coba lagi.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function _audit(repos, type, id, created, before, after) {
  if (repos.AuditLogs && repos.AuditLogs.log) {
    repos.AuditLogs.log(type, id, created ? 'create' : 'update', 'owner', 'web_dashboard', before, after, '');
  }
}

function _strip(row) {
  const out = Object.assign({}, row);
  if (out.statement_check) out.statement_check = JSON.parse(out.statement_check);
  if (out.installments) out.installments = JSON.parse(out.installments);
  delete out._rowNumber;
  return out;
}

const SettingsService = {
  /** Overridable in tests. */
  repos: null,
  notifications: null,

  getSettings(token) {
    const { auth, config, utils, repos, notifications } = _setDeps();
    auth.verify(token);
    const { known } = config.report();
    return {
      env: config.appEnv(),
      accounts: repos.Accounts.listAll().map(_strip),
      categories: repos.Categories.listAll().map(_strip),
      config: known.map(k => ({ name: k.name, required: k.required, status: k.status, description: k.description })),
      notifications: notifications.getSettings(),
      notification_status: notifications.status(),
      period: utils.Periods.readConfig(repos)
    };
  },

  saveAccount(token, input) {
    const { auth, utils, repos } = _setDeps();
    auth.verify(token);
    if (!input || typeof input !== 'object') throw new SettingsError('Data rekening kosong.');

    const name = _text(input.account_name, SETTINGS_LIMITS.name);
    if (!name) throw new SettingsError('Nama rekening wajib diisi.');
    const type = _text(input.account_type, 20);
    if (ACCOUNT_TYPES.indexOf(type) === -1) throw new SettingsError(`Jenis rekening harus salah satu dari: ${ACCOUNT_TYPES.join(', ')}.`);
    const fields = {
      account_name: name,
      account_type: type,
      institution: _text(input.institution, SETTINGS_LIMITS.institution),
      aliases: _list(input.aliases, SETTINGS_LIMITS.aliases),
      ai_notes: _text(input.ai_notes, SETTINGS_LIMITS.notes),
      is_active: input.is_active === undefined ? true : _bool(input.is_active)
    };
    _assertNoLongNumbers({ Nama: fields.account_name, Institusi: fields.institution, Alias: fields.aliases, Catatan: fields.ai_notes });

    return _withLock(() => {
      const all = repos.Accounts.listAll();
      const id = input.account_id ? _text(input.account_id, 80) : utils.Ids.accountId(name);
      if (input.account_id && !all.some(a => a.account_id === id)) throw new SettingsError('Rekening tidak ditemukan.');
      const others = all.filter(a => a.account_id !== id);

      if (others.some(a => String(a.account_name).trim().toLowerCase() === name.toLowerCase())) {
        throw new SettingsError(`Nama "${name}" sudah dipakai rekening lain.`);
      }
      if (fields.is_active) {
        const mine = fields.aliases ? fields.aliases.split(',').map(x => x.trim().toLowerCase()) : [];
        others.filter(a => _bool(a.is_active)).forEach(a => {
          const theirs = String(a.aliases || '').split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
          const clash = mine.find(x => theirs.indexOf(x) !== -1);
          if (clash) throw new SettingsError(`Alias "${clash}" sudah dipakai ${a.account_name}. Alias harus unik supaya AI tidak bingung.`);
        });
      }

      const now = new Date().toISOString();
      const existing = all.find(a => a.account_id === id);
      const card = _cardFields(input, type, existing);
      if (type === 'credit_card' && input.statement_check !== undefined) {
        const check = input.statement_check;
        if (check !== '') {
          if (!check || typeof check.date !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(check.date) ||
              !Number.isSafeInteger(check.amount) || check.amount < 0 || check.amount > 10000000000 ||
              typeof check.includePayments !== 'boolean') throw new SettingsError('Lengkapi tanggal dan nominal tagihan.');
          const [year, month, day] = check.date.split('-').map(Number);
          const statementDay = Number(card.statement_day ?? existing?.statement_day);
          if (!statementDay || day !== Math.min(statementDay, new Date(Date.UTC(year, month, 0)).getUTCDate()) ||
              check.date > utils.Dates.todayDate()) throw new SettingsError('Pilih tanggal cetak yang sudah lewat.');
        }
        fields.statement_check = check === '' ? '' : JSON.stringify({ date: check.date, amount: check.amount, includePayments: check.includePayments });
      } else if (type !== 'credit_card' && existing?.statement_check) fields.statement_check = '';
      if (type === 'credit_card' && input.installments !== undefined && input.installments !== '') {
        const plans = input.installments;
        if (!Array.isArray(plans) || plans.length > 100) throw new SettingsError('Maksimal 100 cicilan per kartu.');
        const day = Number(card.statement_day ?? existing?.statement_day);
        const purchases = new Map(plans.length ? repos.Transactions.list({ account_id: id, type: 'expense', status: 'confirmed' })
          .map(t => [t.transaction_id, t]) : []);
        const saved = plans.map(plan => {
          const purchase = plan && purchases.get(plan.transaction_id);
          if (!purchase || purchase.account_id !== id || !day) throw new SettingsError('Pilih pembelian yang berbeda dan isi tanggal cetak.');
          purchases.delete(plan.transaction_id);
          const { first, months, monthly } = plan;
          if (typeof first !== 'string' || !/^\d{4}-(0[1-9]|1[0-2])$/.test(first) ||
              !Number.isInteger(months) || months < 2 || months > 120 ||
              !Number.isSafeInteger(monthly) || monthly < 1 || monthly * (months - 1) >= purchase.amount) {
            throw new SettingsError('Periksa bulan pertama, tenor, dan nominal cicilan.');
          }
          const [year, month] = first.split('-').map(Number);
          const printDay = Math.min(day, new Date(Date.UTC(year, month, 0)).getUTCDate());
          if (first + '-' + String(printDay).padStart(2, '0') < purchase.date) throw new SettingsError('Cicilan pertama mendahului pembelian.');
          return { transaction_id: purchase.transaction_id, first, months, monthly };
        });
        fields.installments = saved.length ? JSON.stringify(saved) : '';
      } else if (type !== 'credit_card' && existing?.installments) fields.installments = '';
      const supportsStyle = ['credit_card', 'bank', 'ewallet'].includes(type);
      if (supportsStyle && input.card_style !== undefined) {
        const style = input.card_style;
        const valid = /^(auto|slate|sage|peach|cloud):(none|bca|jago|blu|mandiri|bni|bri|cimb|gopay|ovo|dana|shopeepay):(none|visa|mastercard|gpn):(on|off)$/;
        if (typeof style !== 'string' || (style && !valid.test(style))) {
          throw new SettingsError('Pilih desain kartu yang tersedia.');
        }
        fields.card_style = style;
      } else if (!supportsStyle && existing && existing.card_style) {
        fields.card_style = '';
      }
      const columns = ['statement_check', 'installments', 'card_style'].filter(key => fields[key] !== undefined);
      if (Object.keys(card).length) columns.push(...CARD_COLUMNS);
      if (columns.length && typeof repos.Accounts.ensureColumns === 'function') repos.Accounts.ensureColumns(columns);
      const entity = Object.assign({ account_id: id, updated_at: now }, fields, card);
      if (!existing) {
        entity.created_at = now;
        entity.display_order = all.length + 1;
      }
      const res = repos.Accounts.upsertById('account_id', entity);
      _audit(repos, 'account', id, res.created, res.before, res.entity);
      return _strip(res.entity);
    });
  },

  saveCategory(token, input) {
    const { auth, utils, repos } = _setDeps();
    auth.verify(token);
    if (!input || typeof input !== 'object') throw new SettingsError('Data kategori kosong.');

    const name = _text(input.category_name, SETTINGS_LIMITS.name);
    if (!name) throw new SettingsError('Nama kategori wajib diisi.');
    const fields = {
      category_name: name,
      keywords: _list(input.keywords, SETTINGS_LIMITS.keywords),
      ai_notes: _text(input.ai_notes, SETTINGS_LIMITS.notes),
      is_active: input.is_active === undefined ? true : _bool(input.is_active)
    };
    _assertNoLongNumbers({ Nama: fields.category_name, Keyword: fields.keywords, Catatan: fields.ai_notes });

    return _withLock(() => {
      const all = repos.Categories.listAll();
      const existing = input.category_id ? all.find(c => c.category_id === input.category_id) : null;
      let allocationChanged = false;
      if (input.category_id && !existing) throw new SettingsError('Kategori tidak ditemukan.');

      let type;
      if (existing) {
        // Changing income/expense would silently reclassify historical transactions.
        type = existing.category_type;
        if (input.category_type && input.category_type !== type) {
          throw new SettingsError('Jenis kategori tidak bisa diubah setelah dibuat. Buat kategori baru dan nonaktifkan yang lama.');
        }
      } else {
        type = _text(input.category_type, 10);
        if (CATEGORY_TYPES.indexOf(type) === -1) throw new SettingsError('Jenis kategori harus "expense" atau "income".');
      }

      // Daily spending limit (integer rupiah, 0 = off) only makes sense for expenses.
      const limitRaw = input.daily_limit === undefined || input.daily_limit === null || input.daily_limit === '' ? 0 : Number(input.daily_limit);
      if (!Number.isInteger(limitRaw) || limitRaw < 0) throw new SettingsError('Batas harian harus bilangan bulat rupiah ≥ 0.');
      if (type !== 'expense' && limitRaw > 0) throw new SettingsError('Batas harian hanya untuk kategori pengeluaran.');
      fields.daily_limit = limitRaw;

      // Account that carries this category's budget. Not sent = unchanged, '' = not allocated.
      if (input.budget_account_id !== undefined && input.budget_account_id !== null) {
        const accountId = _text(input.budget_account_id, 80);
        const before = existing ? String(existing.budget_account_id || '') : '';
        if (accountId !== before) {
          if (accountId) {
            if (type !== 'expense') throw new SettingsError('Alokasi rekening hanya untuk kategori pengeluaran.');
            const account = repos.Accounts.listAll().find(a => a.account_id === accountId);
            if (!account) throw new SettingsError('Rekening tidak ditemukan.');
            if (!_bool(account.is_active)) throw new SettingsError(`${account.account_name} sudah nonaktif. Pilih rekening yang aktif ya.`);
          }
          allocationChanged = true;
          fields.budget_account_id = accountId;
        }
      }

      const id = existing ? existing.category_id : utils.Ids.categoryId(name);
      if (all.some(c => c.category_id !== id && c.category_type === type && String(c.category_name).trim().toLowerCase() === name.toLowerCase())) {
        throw new SettingsError(`Kategori "${name}" sudah ada.`);
      }

      const now = new Date().toISOString();
      const entity = Object.assign({ category_id: id, category_type: type, updated_at: now }, fields);
      if (!existing) entity.created_at = now;
      if (allocationChanged && typeof repos.Categories.ensureColumns === 'function') {
        repos.Categories.ensureColumns(['budget_account_id']); // older sheets get the column on first save
      }
      const res = repos.Categories.upsertById('category_id', entity);
      _audit(repos, 'category', id, res.created, res.before, res.entity);
      return _strip(res.entity);
    });
  },

  listBudgets(token, month) {
    const { auth, repos } = _setDeps();
    auth.verify(token);
    if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw new SettingsError('Bulan harus format YYYY-MM.');
    return repos.Budgets.listByMonth(month).map(_strip);
  },

  saveBudget(token, input) {
    const { auth, repos } = _setDeps();
    auth.verify(token);
    if (!input || typeof input !== 'object') throw new SettingsError('Data anggaran kosong.');
    const month = String(input.month || '');
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new SettingsError('Bulan harus format YYYY-MM.');
    const amount = Number(input.planned_amount);
    if (!Number.isInteger(amount) || amount < 0) throw new SettingsError('Anggaran harus bilangan bulat rupiah ≥ 0.');
    const cat = repos.Categories.listAll().find(c => c.category_id === input.category_id);
    if (!cat) throw new SettingsError('Kategori tidak ditemukan.');
    if (cat.category_type !== 'expense') throw new SettingsError('Anggaran hanya untuk kategori pengeluaran.');

    return _withLock(() => {
      const before = repos.Budgets.getBudget(month, cat.category_id);
      const saved = repos.Budgets.saveBudget(month, cat.category_id, amount);
      _audit(repos, 'budget', saved.budget_id, !before, before ? _strip(before) : null, _strip(saved));
      return _strip(saved);
    });
  },

  savePeriodSettings(token, input) {
    const { auth, utils, repos } = _setDeps();
    auth.verify(token);
    if (!input || typeof input !== 'object') throw new SettingsError('Data periode kosong.');
    const mode = String(input.mode || '').trim().toLowerCase();
    if (mode !== 'monthly' && mode !== 'payday') {
      throw new SettingsError('Mode periode harus "monthly" atau "payday".');
    }
    const paydayDay = Number(input.payday_day);
    if (!Number.isInteger(paydayDay) || paydayDay < 1 || paydayDay > 31) {
      throw new SettingsError('Tanggal gajian harus antara 1 sampai 31.');
    }
    if (!repos.Settings || typeof repos.Settings.setValues !== 'function') {
      throw new SettingsError('Sheet Settings tidak tersedia.');
    }

    return _withLock(() => {
      const before = utils.Periods.readConfig(repos);
      const next = { mode, payday_day: paydayDay };
      repos.Settings.setValues(
        { period_mode: next.mode, payday_day: String(next.payday_day) },
        PERIOD_SETTING_DESCRIPTIONS
      );
      _audit(repos, 'settings', 'period', false, before, next);
      return next;
    });
  }
};

/** google.script.run entrypoints. */
function getSettings(token) { return SettingsService.getSettings(token); }
function saveAccount(token, input) { return SettingsService.saveAccount(token, input); }
function saveCategory(token, input) { return SettingsService.saveCategory(token, input); }
function listBudgetSettings(token, month) { return SettingsService.listBudgets(token, month); }
function saveBudgetSetting(token, input) { return SettingsService.saveBudget(token, input); }
function savePeriodSettings(token, input) { return SettingsService.savePeriodSettings(token, input); }

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SettingsService, getSettings, saveAccount, saveCategory, listBudgetSettings, saveBudgetSetting, savePeriodSettings, ACCOUNT_TYPES };
}
