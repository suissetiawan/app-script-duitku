/**
 * Dashboard settings: accounts, categories and budgets edited by the owner.
 * Uses a mock sheet adapter so the real repositories (header mapping, upsert by ID) run.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Repos = require('../src/Repositories.js');
const { SettingsService, getSettings, saveAccount, saveCategory, saveBudgetSetting } = require('../src/SettingsService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const AuthSecurity = require('../src/AuthSecurity.js');

const PIN = '480913';

function sheet(headers, rows = []) {
  const data = [headers, ...rows];
  return {
    data,
    getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
    getLastRow: () => data.length,
    getLastColumn: () => headers.length,
    appendRow: (r) => data.push(r.slice()),
    getRange: (row, col, nr, nc) => ({
      getValues: () => data.slice(row - 1, row - 1 + nr).map(r => r.slice(col - 1, col - 1 + nc)),
      setValues: (vals) => { vals.forEach((v, i) => { data[row - 1 + i] = v.slice(); }); }
    })
  };
}

let sheets, repos, token, audits;

beforeEach(() => {
  sheets = {
    Accounts: sheet(['account_id', 'account_name', 'account_type', 'account_group', 'institution', 'is_active', 'display_order', 'created_at', 'updated_at', 'aliases', 'ai_notes'], [
      ['acc_bca', 'BCA Debit', 'bank', '', 'BCA', true, 1, 't', 't', 'bca, m-bca', ''],
      ['acc_old', 'Rekening Lama', 'bank', '', '', false, 2, 't', 't', 'debit', '']
    ]),
    Categories: sheet(['category_id', 'category_name', 'category_type', 'parent_category_id', 'monthly_budget_default', 'keywords', 'is_active', 'created_at', 'updated_at', 'ai_notes', 'daily_limit'], [
      ['cat_food', 'Food & Beverage', 'expense', '', 0, 'makan', true, 't', 't', '', 0],
      ['cat_salary', 'Salary', 'income', '', 0, 'gaji', true, 't', 't', '', 0]
    ]),
    Budgets: sheet(['budget_id', 'month', 'category_id', 'planned_amount', 'created_at', 'updated_at'])
  };
  const adapter = { getSheetByName: (n) => sheets[n] };
  audits = [];
  repos = {
    Accounts: new Repos.AccountRepository({ sheetAdapter: adapter }),
    Categories: new Repos.CategoryRepository({ sheetAdapter: adapter }),
    Budgets: new Repos.BudgetRepository({ sheetAdapter: adapter }),
    AuditLogs: { log: (...args) => audits.push(args) }
  };
  SettingsService.repos = repos;
  SettingsService.notifications = {
    getSettings: () => ({ report_enabled: false, report_time: '21:00', report_day: 'today', alerts_enabled: true, notify_channel: 'slack', notify_target: '' }),
    status: () => ({ trigger_installed: false, gateway_configured: false, last_report_date: null })
  };

  let secret = null;
  DashboardAuth.deps = {
    config: { get: (n) => (n === 'DASHBOARD_PIN' ? PIN : null) },
    auth: AuthSecurity, cache: null,
    getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {},
    randomHex: () => 'e'.repeat(64)
  };
  token = DashboardAuth.login(PIN).token;
});

describe('authorization', () => {
  test('every settings function rejects calls without a valid session', () => {
    [
      () => getSettings(undefined),
      () => saveAccount('nope', { account_name: 'X', account_type: 'bank' }),
      () => saveCategory('', { category_name: 'X', category_type: 'expense' }),
      () => saveBudgetSetting(null, { month: '2026-11', category_id: 'cat_food', planned_amount: 1 })
    ].forEach(fn => assert.throws(fn, /UNAUTHORIZED/));
  });
});

describe('getSettings', () => {
  test('returns accounts, categories and config status without secret values', () => {
    const prev = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = 'super-secret-value';
    try {
      const s = getSettings(token);
      assert.equal(s.accounts.length, 2);
      assert.equal(s.categories.length, 2);
      assert.equal(s.accounts[0]._rowNumber, undefined);
      assert.ok(s.config.find(c => c.name === 'GEMINI_API_KEY'));
      assert.equal(s.notifications.report_time, '21:00');
      assert.equal(s.notification_status.trigger_installed, false);
      assert.equal(JSON.stringify(s).includes('super-secret-value'), false);
    } finally {
      if (prev === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prev;
    }
  });
});

describe('saveAccount', () => {
  test('creates an account with a stable ID, normalized aliases and an audit entry', () => {
    const acc = saveAccount(token, { account_name: ' Bank Jago ', account_type: 'bank', aliases: 'jago, Kantong Belanja ,jago,', ai_notes: 'Belanja bulanan' });
    assert.match(acc.account_id, /^acc_bank_jago_/);
    assert.equal(acc.account_name, 'Bank Jago');
    assert.equal(acc.aliases, 'jago, Kantong Belanja');
    assert.equal(acc.is_active, true);
    assert.equal(sheets.Accounts.data.length, 4);
    assert.equal(audits[0][2], 'create');
  });

  test('updates by ID without touching other rows', () => {
    const acc = saveAccount(token, { account_id: 'acc_bca', account_name: 'BCA Debit', account_type: 'bank', aliases: 'bca, qris bca', is_active: true });
    assert.equal(acc.aliases, 'bca, qris bca');
    assert.equal(sheets.Accounts.data[1][9], 'bca, qris bca');
    assert.equal(sheets.Accounts.data[2][1], 'Rekening Lama');
    assert.equal(audits[0][2], 'update');
  });

  test('rejects missing name, bad type, duplicate name, unknown ID', () => {
    assert.throws(() => saveAccount(token, { account_type: 'bank' }), /Nama rekening wajib/);
    assert.throws(() => saveAccount(token, { account_name: 'X', account_type: 'savings' }), /Jenis rekening/);
    assert.throws(() => saveAccount(token, { account_name: 'bca debit', account_type: 'bank' }), /sudah dipakai/);
    assert.throws(() => saveAccount(token, { account_id: 'acc_ghost', account_name: 'Ghost', account_type: 'bank' }), /tidak ditemukan/);
  });

  test('rejects an alias already used by another active account; inactive accounts do not block', () => {
    assert.throws(() => saveAccount(token, { account_name: 'BCA Kredit', account_type: 'credit_card', aliases: 'm-bca' }), /Alias "m-bca" sudah dipakai BCA Debit/);
    assert.ok(saveAccount(token, { account_name: 'BRI Debit', account_type: 'bank', aliases: 'debit' }));
  });

  test('never stores account or card numbers', () => {
    assert.throws(() => saveAccount(token, { account_name: 'BCA 1234567890', account_type: 'bank' }), /nomor rekening/);
    assert.throws(() => saveAccount(token, { account_name: 'Kartu', account_type: 'credit_card', aliases: '4111 1111 1111 1111' }), /nomor rekening/);
  });
});

describe('saveCategory', () => {
  test('creates and updates a category; keywords normalized', () => {
    const cat = saveCategory(token, { category_name: 'Hewan Peliharaan', category_type: 'expense', keywords: 'kucing,whiskas, kucing' });
    assert.match(cat.category_id, /^cat_hewan_/);
    assert.equal(cat.keywords, 'kucing, whiskas');
    const updated = saveCategory(token, { category_id: cat.category_id, category_name: 'Hewan Peliharaan', ai_notes: 'Makanan dan dokter hewan' });
    assert.equal(updated.ai_notes, 'Makanan dan dokter hewan');
    assert.equal(updated.category_type, 'expense');
  });

  test('daily limit: integer rupiah, expense categories only', () => {
    const cat = saveCategory(token, { category_id: 'cat_food', category_name: 'Food & Beverage', daily_limit: 150000 });
    assert.equal(cat.daily_limit, 150000);
    assert.throws(() => saveCategory(token, { category_id: 'cat_food', category_name: 'Food & Beverage', daily_limit: 1500.5 }), /bilangan bulat/);
    assert.throws(() => saveCategory(token, { category_id: 'cat_food', category_name: 'Food & Beverage', daily_limit: -1 }), /bilangan bulat/);
    assert.throws(() => saveCategory(token, { category_id: 'cat_salary', category_name: 'Salary', daily_limit: 1000 }), /hanya untuk kategori pengeluaran/);
    assert.equal(saveCategory(token, { category_id: 'cat_salary', category_name: 'Salary' }).daily_limit, 0);
  });

  test('category type cannot change after creation (protects history)', () => {
    assert.throws(() => saveCategory(token, { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'income' }), /tidak bisa diubah/);
  });

  test('rejects bad type and duplicate names within the same type', () => {
    assert.throws(() => saveCategory(token, { category_name: 'X', category_type: 'transfer' }), /expense.*income/);
    assert.throws(() => saveCategory(token, { category_name: 'food & beverage', category_type: 'expense' }), /sudah ada/);
  });
});

describe('saveBudgetSetting', () => {
  test('saves an integer budget for an expense category', () => {
    const b = saveBudgetSetting(token, { month: '2026-11', category_id: 'cat_food', planned_amount: 1500000 });
    assert.equal(b.planned_amount, 1500000);
    assert.equal(sheets.Budgets.data.length, 2);
  });

  test('rejects fractions, negatives, bad month, income categories and unknown categories', () => {
    const base = { month: '2026-11', category_id: 'cat_food', planned_amount: 1000 };
    assert.throws(() => saveBudgetSetting(token, { ...base, planned_amount: 1000.5 }), /bilangan bulat/);
    assert.throws(() => saveBudgetSetting(token, { ...base, planned_amount: -5 }), /bilangan bulat/);
    assert.throws(() => saveBudgetSetting(token, { ...base, month: '2026-13' }), /YYYY-MM/);
    assert.throws(() => saveBudgetSetting(token, { ...base, category_id: 'cat_salary' }), /pengeluaran/);
    assert.throws(() => saveBudgetSetting(token, { ...base, category_id: 'cat_x' }), /tidak ditemukan/);
  });
});

describe('budget account of a category', () => {
  const food = (extra) => Object.assign({ category_id: 'cat_food', category_name: 'Food & Beverage', keywords: 'makan' }, extra);
  const stored = () => repos.Categories.listAll().find(c => c.category_id === 'cat_food');

  // Grow the header like a real sheet does, so ensureColumns can add the new column.
  const growable = (name) => {
    const s = sheets[name];
    s.getLastColumn = () => s.data[0].length;
    const base = s.getRange;
    s.getRange = (row, col, nr, nc) => {
      const range = base(row, col, nr, nc);
      if (row === 1 && col > s.data[0].length) range.setValues = (vals) => { s.data[0] = s.data[0].concat(vals[0]); };
      return range;
    };
  };

  test('older sheet gets the column on first save; an untouched field stays; empty clears it', () => {
    growable('Categories');
    saveCategory(token, food());
    assert.equal(sheets.Categories.data[0].includes('budget_account_id'), false, 'no column until it is needed');

    saveCategory(token, food({ budget_account_id: 'acc_bca' }));
    assert.equal(stored().budget_account_id, 'acc_bca');
    saveCategory(token, food({ daily_limit: 5000 }));
    assert.equal(stored().budget_account_id, 'acc_bca');
    saveCategory(token, food({ budget_account_id: '' }));
    assert.equal(stored().budget_account_id, '');
  });

  test('rejects unknown or inactive accounts, income categories and calls without a session', () => {
    growable('Categories');
    assert.throws(() => saveCategory(token, food({ budget_account_id: 'acc_nope' })), /Rekening tidak ditemukan/);
    assert.throws(() => saveCategory(token, food({ budget_account_id: 'acc_old' })), /sudah nonaktif/);
    assert.throws(() => saveCategory(token, { category_id: 'cat_salary', category_name: 'Salary', budget_account_id: 'acc_bca' }), /kategori pengeluaran/);
    assert.throws(() => saveCategory('nope', food({ budget_account_id: 'acc_bca' })), /UNAUTHORIZED/);
  });

  test('an account deactivated later does not block other edits', () => {
    growable('Categories');
    saveCategory(token, food({ budget_account_id: 'acc_bca' }));
    saveAccount(token, { account_id: 'acc_bca', account_name: 'BCA Debit', account_type: 'bank', is_active: false });
    saveCategory(token, food({ budget_account_id: 'acc_bca', keywords: 'makan, minum' }));
    assert.equal(stored().keywords, 'makan, minum');
  });
});
