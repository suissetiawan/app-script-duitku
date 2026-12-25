/**
 * Numi - Daily report & daily-limit alerts
 *
 * Business logic lives here (same calculator as the dashboard); delivery goes through the
 * Cloudflare Worker (`POST <GATEWAY_URL>/internal/notify`, HMAC-signed), which owns the
 * Slack token and channel adapters.
 *
 * Settings (sheet `Settings`, non-secret):
 *   report_enabled  TRUE/FALSE      report_time  HH:MM (WIB, :00 or :30)
 *   report_day      today|yesterday alerts_enabled TRUE/FALSE
 *   notify_channel  slack           notify_target Slack channel/user ID
 *   monthly_enabled TRUE/FALSE      monthly_day 1-28   monthly_time HH:00 (WIB)
 *   monthly_ai      TRUE/FALSE (AI review & suggestions in the monthly report)
 * Per-category limit: `Categories.daily_limit` (integer rupiah, 0 = off, expense only).
 */

const REPORT_TRIGGER_HANDLER = 'runDailyReport';
const LAST_REPORT_PROPERTY = 'LAST_DAILY_REPORT_DATE';
const NOTIFY_CHANNELS = ['slack'];
const NOTIFY_DEFAULTS = {
  report_enabled: false,
  report_time: '21:00',
  report_day: 'today',
  alerts_enabled: true,
  notify_channel: 'slack',
  notify_target: '',
  monthly_enabled: false,
  monthly_day: 1,
  monthly_time: '08:00',
  monthly_ai: true
};
const SETTING_DESCRIPTIONS = {
  report_enabled: 'Kirim laporan harian',
  report_time: 'Jam laporan harian (HH:MM, WIB)',
  report_day: 'Periode laporan: today atau yesterday',
  alerts_enabled: 'Kirim alert saat batas harian kategori terlampaui',
  notify_channel: 'Channel notifikasi (slack)',
  notify_target: 'ID channel Slack tujuan laporan & alert',
  monthly_enabled: 'Kirim laporan bulanan (bulan sebelumnya)',
  monthly_day: 'Tanggal kirim laporan bulanan (1-28)',
  monthly_time: 'Jam laporan bulanan (HH:00, WIB)',
  monthly_ai: 'Sertakan review dan saran AI di laporan bulanan'
};
const NOTIFY_MONTHLY_HANDLER = 'runMonthlyReport';
const NOTIFY_LAST_MONTHLY_PROPERTY = 'LAST_MONTHLY_REPORT_MONTH';
const DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

function _notifDeps() {
  const pick = (name, file, key) => {
    if (typeof globalThis !== 'undefined' && typeof globalThis[name] !== 'undefined') return globalThis[name];
    const mod = require(file);
    return key ? mod[key] : mod;
  };
  return {
    repos: (typeof Repositories !== 'undefined') ? Repositories : pick('Repositories', './Repositories.js', 'Repositories'),
    config: (typeof Config !== 'undefined') ? Config : pick('Config', './Config.js', 'Config'),
    auth: (typeof AuthSecurity !== 'undefined') ? AuthSecurity : pick('AuthSecurity', './AuthSecurity.js'),
    dashAuth: (typeof DashboardAuth !== 'undefined') ? DashboardAuth : pick('DashboardAuth', './DashboardAuth.js', 'DashboardAuth'),
    calc: (typeof FinancialCalculator !== 'undefined') ? FinancialCalculator : pick('FinancialCalculator', './FinancialCalculator.js'),
    utils: (typeof Utils !== 'undefined') ? Utils : pick('Utils', './Utils.js'),
    fetch: (url, options) => {
      const res = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true, timeoutSeconds: 20 }, options));
      return { status: res.getResponseCode(), body: res.getContentText() };
    },
    reports: (typeof ReportService !== 'undefined') ? ReportService : pick('ReportService', './ReportService.js', 'ReportService'),
    triggers: (typeof ScriptApp !== 'undefined') ? ScriptApp : null,
    props: (typeof PropertiesService !== 'undefined') ? PropertiesService.getScriptProperties() : null,
    today: null
  };
}

class NotifyError extends Error {
  constructor(message) {
    super(`INVALID_SETTINGS: ${message}`);
  }
}

const _notifyBool = (v) => v === true || String(v).toUpperCase() === 'TRUE';
const _int = (v) => {
  const n = Number(v);
  return Number.isInteger(n) ? n : 0;
};

/** "2026-11-28" → "Jumat, 28 Nov 2026" (no Intl dependency). */
function formatReportDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${DAY_NAMES[weekday]}, ${d} ${MONTH_NAMES[m - 1]} ${y}`;
}

/** "2026-12-01" → "2026-11" (or previous payday period when payday mode is active). */
function _notifyPrevPeriod(ymd, repos, utils) {
  const cfg = utils.Periods.readConfig(repos);
  const current = utils.Periods.periodForDate(ymd, cfg);
  return utils.Periods.shiftMonth(current, -1);
}

function shiftDate(ymd, days) {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

const NotificationService = {
  /** Overridable in tests. */
  deps: null,

  _d() {
    return NotificationService.deps || _notifDeps();
  },

  _today() {
    const d = NotificationService._d();
    return d.today ? d.today() : d.utils.Dates.todayDate();
  },

  _money(n) {
    return NotificationService._d().utils.Money.formatIdr(n);
  },

  // ── Settings ────────────────────────────────────────────────────────────

  getSettings() {
    const { repos } = NotificationService._d();
    const raw = repos.Settings ? repos.Settings.getMap() : {};
    const has = (k) => raw[k] !== undefined && raw[k] !== '';
    return {
      report_enabled: has('report_enabled') ? _notifyBool(raw.report_enabled) : NOTIFY_DEFAULTS.report_enabled,
      report_time: /^([01]\d|2[0-3]):[0-5]\d$/.test(raw.report_time || '') ? raw.report_time : NOTIFY_DEFAULTS.report_time,
      report_day: raw.report_day === 'yesterday' ? 'yesterday' : 'today',
      alerts_enabled: has('alerts_enabled') ? _notifyBool(raw.alerts_enabled) : NOTIFY_DEFAULTS.alerts_enabled,
      notify_channel: NOTIFY_CHANNELS.indexOf(raw.notify_channel) !== -1 ? raw.notify_channel : 'slack',
      notify_target: String(raw.notify_target || '').trim(),
      monthly_enabled: has('monthly_enabled') ? _notifyBool(raw.monthly_enabled) : NOTIFY_DEFAULTS.monthly_enabled,
      monthly_day: (_int(raw.monthly_day) >= 1 && _int(raw.monthly_day) <= 28) ? _int(raw.monthly_day) : NOTIFY_DEFAULTS.monthly_day,
      monthly_time: /^([01]\d|2[0-3]):00$/.test(raw.monthly_time || '') ? raw.monthly_time : NOTIFY_DEFAULTS.monthly_time,
      monthly_ai: has('monthly_ai') ? _notifyBool(raw.monthly_ai) : NOTIFY_DEFAULTS.monthly_ai
    };
  },

  /** Validates and normalizes dashboard input; throws INVALID_SETTINGS. */
  validateSettings(input) {
    if (!input || typeof input !== 'object') throw new NotifyError('Data pengaturan kosong.');
    const time = String(input.report_time || '').trim();
    if (!/^([01]\d|2[0-3]):(00|30)$/.test(time)) throw new NotifyError('Jam laporan harus HH:00 atau HH:30, misalnya 21:00.');
    const day = String(input.report_day || 'today');
    if (['today', 'yesterday'].indexOf(day) === -1) throw new NotifyError('Periode laporan harus "today" atau "yesterday".');
    const channel = String(input.notify_channel || 'slack');
    if (NOTIFY_CHANNELS.indexOf(channel) === -1) throw new NotifyError('Untuk saat ini channel yang didukung hanya Slack.');
    const target = String(input.notify_target || '').trim();
    if (target && !/^[CGDU][A-Z0-9]{6,20}$/.test(target)) {
      throw new NotifyError('ID channel Slack tidak valid. Contoh: C0123ABCD (channel) atau U0123ABCD (DM).');
    }
    // Older dashboards may not send the monthly fields: keep what is stored.
    const current = NotificationService.getSettings();
    const pickField = (k) => (input[k] === undefined ? current[k] : input[k]);
    const monthlyDay = Number(pickField('monthly_day'));
    if (!Number.isInteger(monthlyDay) || monthlyDay < 1 || monthlyDay > 28) {
      throw new NotifyError('Tanggal laporan bulanan harus 1 sampai 28.');
    }
    const monthlyTime = String(pickField('monthly_time') || '').trim();
    if (!/^([01]\d|2[0-3]):00$/.test(monthlyTime)) throw new NotifyError('Jam laporan bulanan harus jam bulat, misalnya 08:00.');
    const settings = {
      report_enabled: _notifyBool(input.report_enabled),
      report_time: time,
      report_day: day,
      alerts_enabled: _notifyBool(input.alerts_enabled),
      notify_channel: channel,
      notify_target: target,
      monthly_enabled: _notifyBool(pickField('monthly_enabled')),
      monthly_day: monthlyDay,
      monthly_time: monthlyTime,
      monthly_ai: _notifyBool(pickField('monthly_ai'))
    };
    if ((settings.report_enabled || settings.alerts_enabled || settings.monthly_enabled) && !target) {
      throw new NotifyError('Isi ID channel Slack tujuan sebelum mengaktifkan laporan atau alert.');
    }
    return settings;
  },

  /** Saves settings and (re)installs the daily trigger. Requires a dashboard session. */
  saveSettings(token, input) {
    const d = NotificationService._d();
    d.dashAuth.verify(token);
    const settings = NotificationService.validateSettings(input);
    const before = NotificationService.getSettings();
    const stored = {};
    Object.keys(settings).forEach(k => {
      stored[k] = typeof settings[k] === 'boolean' ? (settings[k] ? 'TRUE' : 'FALSE') : String(settings[k]);
    });
    d.repos.Settings.setValues(stored, SETTING_DESCRIPTIONS);
    if (d.repos.AuditLogs && d.repos.AuditLogs.log) {
      d.repos.AuditLogs.log('settings', 'notifications', 'update', 'owner', 'web_dashboard', before, settings, '');
    }
    const schedule = NotificationService.applySchedule(settings);
    return { settings, schedule };
  },

  /** Replaces the daily and monthly report triggers to match the settings. */
  applySchedule(settings) {
    const { triggers } = NotificationService._d();
    if (!triggers) return { scheduled: false, reason: 'no_trigger_service' };
    triggers.getProjectTriggers()
      .filter(t => [REPORT_TRIGGER_HANDLER, NOTIFY_MONTHLY_HANDLER].indexOf(t.getHandlerFunction()) !== -1)
      .forEach(t => triggers.deleteTrigger(t));
    const result = { scheduled: false, monthly: { scheduled: false } };
    if (settings.report_enabled) {
      const [hour, minute] = settings.report_time.split(':').map(Number);
      triggers.newTrigger(REPORT_TRIGGER_HANDLER)
        .timeBased()
        .everyDays(1)
        .atHour(hour)
        .nearMinute(minute)
        .inTimezone('Asia/Jakarta')
        .create();
      result.scheduled = true;
      result.time = settings.report_time;
    }
    if (settings.monthly_enabled) {
      triggers.newTrigger(NOTIFY_MONTHLY_HANDLER)
        .timeBased()
        .onMonthDay(settings.monthly_day)
        .atHour(Number(settings.monthly_time.slice(0, 2)))
        .inTimezone('Asia/Jakarta')
        .create();
      result.monthly = { scheduled: true, day: settings.monthly_day, time: settings.monthly_time };
    }
    return result;
  },

  /** Status for the dashboard: is a trigger installed, is the gateway URL set. */
  status() {
    const d = NotificationService._d();
    const installed = d.triggers
      ? d.triggers.getProjectTriggers().some(t => t.getHandlerFunction() === REPORT_TRIGGER_HANDLER)
      : false;
    const monthlyInstalled = d.triggers
      ? d.triggers.getProjectTriggers().some(t => t.getHandlerFunction() === NOTIFY_MONTHLY_HANDLER)
      : false;
    return {
      trigger_installed: installed,
      monthly_trigger_installed: monthlyInstalled,
      last_monthly_report: d.props ? (d.props.getProperty(NOTIFY_LAST_MONTHLY_PROPERTY) || null) : null,
      gateway_configured: Boolean(d.config.get('GATEWAY_URL')),
      last_report_date: d.props ? (d.props.getProperty(LAST_REPORT_PROPERTY) || null) : null
    };
  },

  // ── Report ──────────────────────────────────────────────────────────────

  /** Builds the Slack-formatted daily report for a date (YYYY-MM-DD). */
  buildDailyReport(date) {
    const { repos, calc, utils } = NotificationService._d();
    const money = NotificationService._money;
    const dayTxns = repos.Transactions.list({ from_date: date, to_date: date });
    const day = calc.calculateSummary(dayTxns);
    const activeCount = calc.filterActiveTransactions(dayTxns).length;
    const categories = repos.Categories.listAll();
    const catById = {};
    categories.forEach(c => { catById[c.category_id] = c; });

    const lines = [`👋 Hai! Ini ringkasan uangmu — *${formatReportDate(date)}*`];
    if (activeCount === 0) {
      lines.push('Belum ada transaksi yang tercatat.');
    } else {
      lines.push(`Pengeluaran: *${money(day.total_expense)}* · Pemasukan: ${money(day.total_income)} · ${activeCount} transaksi`);
      const rows = Object.keys(day.expense_by_category || {})
        .map(id => ({ id, amount: day.expense_by_category[id] }))
        .sort((a, b) => b.amount - a.amount);
      if (rows.length) {
        lines.push('');
        rows.forEach(r => {
          const cat = catById[r.id];
          const name = cat ? cat.category_name : (r.id === 'uncategorized' ? 'Tanpa kategori' : r.id);
          const limit = cat ? _int(cat.daily_limit) : 0;
          const over = limit > 0 && r.amount > limit ? ` 👀 lewat batas ${money(limit)}` : '';
          lines.push(`• ${name} — ${money(r.amount)}${over}`);
        });
      }
    }

    const periodCfg = utils.Periods.readConfig(repos);
    const periodMonth = utils.Periods.periodForDate(date, periodCfg);
    const range = utils.Periods.getRange(periodMonth, periodCfg);
    const monthSummary = calc.calculateSummary(repos.Transactions.list({ from_date: range.from, to_date: range.to }));
    const planned = (repos.Budgets ? repos.Budgets.listByMonth(periodMonth) : [])
      .reduce((sum, b) => sum + _int(b.planned_amount), 0);
    const isPayday = utils.Periods.isCustomPayday(periodCfg);
    const shortRange = isPayday ? utils.Periods.formatShortRange(range.from, range.to) : '';
    lines.push('');
    lines.push(planned > 0
      ? `${isPayday ? `Periode ini (${shortRange})` : 'Bulan ini'}: ${money(monthSummary.total_expense)} dari anggaran ${money(planned)} (${Math.round((monthSummary.total_expense / planned) * 100)}%)`
      : `${isPayday ? `Pengeluaran periode ini (${shortRange})` : 'Pengeluaran bulan ini'}: ${money(monthSummary.total_expense)}`);
    return lines.join('\n');
  },

  /**
   * Time-driven trigger handler. Sends at most one report per date, even if the
   * trigger fires twice. A failed send is not marked as done, so a manual retry works.
   */
  runDailyReport() {
    const d = NotificationService._d();
    const settings = NotificationService.getSettings();
    if (!settings.report_enabled) return { sent: false, reason: 'disabled' };
    const today = NotificationService._today();
    const date = settings.report_day === 'yesterday' ? shiftDate(today, -1) : today;
    const key = `${date}|${settings.report_day}`;
    if (d.props && d.props.getProperty(LAST_REPORT_PROPERTY) === key) return { sent: false, reason: 'already_sent', date };
    const text = NotificationService.buildDailyReport(date);
    NotificationService.send({ channel: settings.notify_channel, target: settings.notify_target, text, kind: 'daily_report' });
    if (d.props) d.props.setProperty(LAST_REPORT_PROPERTY, key);
    return { sent: true, date };
  },

  /** Dashboard "send now" button: sends the report for today regardless of schedule. */
  sendTestReport(token) {
    const d = NotificationService._d();
    d.dashAuth.verify(token);
    const settings = NotificationService.getSettings();
    if (!settings.notify_target) throw new NotifyError('Isi dan simpan ID channel Slack dulu.');
    const today = NotificationService._today();
    const date = settings.report_day === 'yesterday' ? shiftDate(today, -1) : today;
    NotificationService.send({
      channel: settings.notify_channel,
      target: settings.notify_target,
      text: NotificationService.buildDailyReport(date),
      kind: 'daily_report_test'
    });
    return { sent: true, date };
  },

  // ── Monthly report ──────────────────────────────────────────────────────

  /**
   * Monthly trigger handler: reports on the previous (complete) month, at most once
   * per month. A failed send is not marked as done.
   */
  runMonthlyReport() {
    const d = NotificationService._d();
    const settings = NotificationService.getSettings();
    if (!settings.monthly_enabled) return { sent: false, reason: 'disabled' };
    const month = _notifyPrevPeriod(NotificationService._today(), d.repos, d.utils);
    if (d.props && d.props.getProperty(NOTIFY_LAST_MONTHLY_PROPERTY) === month) return { sent: false, reason: 'already_sent', month };
    const report = d.reports.buildMonthly(month, { withAi: settings.monthly_ai, source: 'monthly_report' });
    NotificationService.send({ channel: settings.notify_channel, target: settings.notify_target, text: report.text, kind: 'monthly_report' });
    if (d.props) d.props.setProperty(NOTIFY_LAST_MONTHLY_PROPERTY, month);
    return { sent: true, month, ai: Boolean(report.review && !report.review.error) };
  },

  /** Dashboard button: sends last month's report now, regardless of schedule. */
  sendTestMonthlyReport(token) {
    const d = NotificationService._d();
    d.dashAuth.verify(token);
    const settings = NotificationService.getSettings();
    if (!settings.notify_target) throw new NotifyError('Isi dan simpan ID channel Slack dulu.');
    const month = _notifyPrevPeriod(NotificationService._today(), d.repos, d.utils);
    const report = d.reports.buildMonthly(month, { withAi: settings.monthly_ai, source: 'monthly_report' });
    NotificationService.send({ channel: settings.notify_channel, target: settings.notify_target, text: report.text, kind: 'monthly_report_test' });
    return { sent: true, month, ai_error: report.review && report.review.error ? report.review.error : null };
  },

  // ── Daily-limit alerts ──────────────────────────────────────────────────

  /**
   * Returns alert texts for categories whose daily total crossed `daily_limit`
   * because of `savedTxns`. Only the crossing triggers an alert, so a category that
   * was already over the limit does not alert again on every new expense.
   */
  checkDailyLimits(savedTxns) {
    const { repos, calc } = NotificationService._d();
    const money = NotificationService._money;
    const added = {};
    (savedTxns || []).forEach(t => {
      if (!t || t.type !== 'expense' || (t.status && t.status !== 'confirmed') || !t.category_id || !t.date) return;
      const amount = _int(t.amount);
      if (amount <= 0) return;
      const key = `${t.date}|${t.category_id}`;
      added[key] = (added[key] || 0) + amount;
    });
    const keys = Object.keys(added);
    if (!keys.length) return [];

    const catById = {};
    repos.Categories.listAll().forEach(c => { catById[c.category_id] = c; });
    const today = NotificationService._today();
    const alerts = [];
    const totalsByDate = {};

    keys.forEach(key => {
      const [date, categoryId] = key.split('|');
      const cat = catById[categoryId];
      const limit = cat && cat.category_type === 'expense' ? _int(cat.daily_limit) : 0;
      if (limit <= 0) return;
      if (!totalsByDate[date]) {
        totalsByDate[date] = calc.calculateSummary(repos.Transactions.list({ from_date: date, to_date: date })).expense_by_category || {};
      }
      const after = totalsByDate[date][categoryId] || 0;
      const before = after - added[key];
      if (before <= limit && after > limit) {
        const when = date === today ? 'hari ini' : `pada ${formatReportDate(date)}`;
        alerts.push(`👀 *${cat.category_name} sudah lewat batas harian* — ${money(after)} ${when} (batas ${money(limit)}, lebih ${money(after - limit)}).`);
      }
    });
    return alerts;
  },

  /** Notifications for the gateway to deliver, or [] when alerts are off / no target. */
  alertNotifications(alerts) {
    if (!alerts.length) return [];
    const settings = NotificationService.getSettings();
    if (!settings.alerts_enabled || !settings.notify_target) return [];
    return alerts.map(text => ({ channel: settings.notify_channel, target: settings.notify_target, text, kind: 'daily_limit_alert' }));
  },

  // ── Delivery ────────────────────────────────────────────────────────────

  /** Sends one notification through the Worker. Throws with the Worker/Slack error. */
  send(notification) {
    const d = NotificationService._d();
    const base = String(d.config.get('GATEWAY_URL') || '').replace(/\/+$/, '');
    if (!/^https:\/\//.test(base)) {
      throw new NotifyError('Script Property GATEWAY_URL belum diisi (https://<worker>.workers.dev).');
    }
    const secret = d.config.require('GATEWAY_SHARED_SECRET');
    const envelope = d.auth.signEnvelope({ action: 'notify', notification }, secret);
    const res = d.fetch(`${base}/internal/notify`, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(envelope)
    });
    let body = {};
    try { body = JSON.parse(res.body || '{}'); } catch (e) { body = {}; }
    if (res.status !== 200 || !body.ok) {
      throw new Error(`NOTIFY_FAILED: ${body.error || `HTTP ${res.status}`}`);
    }
    return body;
  }
};

/** Trigger entrypoint (must be a top-level function for ScriptApp). */
function runDailyReport() {
  return NotificationService.runDailyReport();
}

/** Monthly trigger entrypoint. */
function runMonthlyReport() {
  return NotificationService.runMonthlyReport();
}

/** google.script.run entrypoints. */
function saveNotificationSettings(token, input) {
  return NotificationService.saveSettings(token, input);
}

function sendTestReport(token) {
  return NotificationService.sendTestReport(token);
}

function sendTestMonthlyReport(token) {
  return NotificationService.sendTestMonthlyReport(token);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    NotificationService,
    runDailyReport,
    runMonthlyReport,
    sendTestMonthlyReport,
    saveNotificationSettings,
    sendTestReport,
    formatReportDate,
    shiftDate,
    REPORT_TRIGGER_HANDLER,
    LAST_REPORT_PROPERTY
  };
}
