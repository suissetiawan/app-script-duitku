/**
 * Daily report + daily-limit alerts. Real repositories over a mock sheet, real
 * FinancialCalculator, so totals follow the same rules as the dashboard.
 */
const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const Repos = require('../src/Repositories.js');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const Utils = require('../src/Utils.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const {
  NotificationService, runDailyReport, saveNotificationSettings, sendTestReport,
  formatReportDate, shiftDate, REPORT_TRIGGER_HANDLER
} = require('../src/NotificationService.js');
const { ApiHandler } = require('../src/ApiHandler.js');

const TODAY = '2026-11-28';
const TXN_HEADERS = ['transaction_id', 'date', 'type', 'category_id', 'amount', 'account_id', 'to_account_id', 'description', 'status'];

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

let sheets, repos, sent, props, triggers, fetchCalls, fetchResponse, gatewayUrl, verifyOk;

function addTxn(id, date, type, category, amount, status = 'confirmed') {
  sheets.Transactions.data.push([id, date, type, category, amount, 'acc_bca', '', id, status]);
  return { transaction_id: id, date, type, category_id: category, amount, status };
}

function fakeTriggers() {
  const list = [];
  const builder = (handler) => {
    const t = { handler, spec: {} };
    const chain = {
      timeBased: () => chain,
      everyDays: (n) => { t.spec.everyDays = n; return chain; },
      atHour: (h) => { t.spec.hour = h; return chain; },
      nearMinute: (m) => { t.spec.minute = m; return chain; },
      inTimezone: (tz) => { t.spec.tz = tz; return chain; },
      create: () => { list.push({ getHandlerFunction: () => handler, spec: t.spec }); }
    };
    return chain;
  };
  return {
    list,
    getProjectTriggers: () => list.slice(),
    deleteTrigger: (t) => list.splice(list.indexOf(t), 1),
    newTrigger: builder
  };
}

beforeEach(() => {
  sheets = {
    Transactions: sheet(TXN_HEADERS),
    Categories: sheet(['category_id', 'category_name', 'category_type', 'keywords', 'is_active', 'daily_limit'], [
      ['cat_food', 'Food & Beverage', 'expense', '', true, 100000],
      ['cat_transport', 'Transportation', 'expense', '', true, 0],
      ['cat_salary', 'Salary', 'income', '', true, 500000]
    ]),
    Budgets: sheet(['budget_id', 'month', 'category_id', 'planned_amount'], [['b1', '2026-11', 'cat_food', 1000000]]),
    Settings: sheet(['setting_key', 'setting_value', 'description', 'updated_at'])
  };
  const adapter = { getSheetByName: (n) => sheets[n] };
  repos = {
    Transactions: new Repos.TransactionRepository({ sheetAdapter: adapter }),
    Categories: new Repos.CategoryRepository({ sheetAdapter: adapter }),
    Budgets: new Repos.BudgetRepository({ sheetAdapter: adapter }),
    Settings: new Repos.SettingsRepository({ sheetAdapter: adapter }),
    AuditLogs: { log: () => {} }
  };
  sent = [];
  fetchCalls = [];
  fetchResponse = { status: 200, body: '{"ok":true}' };
  gatewayUrl = 'https://gw.example.workers.dev/';
  verifyOk = true;
  const store = {};
  props = { getProperty: (k) => store[k] || null, setProperty: (k, v) => { store[k] = v; } };
  triggers = fakeTriggers();

  NotificationService.deps = {
    repos,
    config: {
      get: (k) => (k === 'GATEWAY_URL' ? gatewayUrl : null),
      require: (k) => { if (k === 'GATEWAY_SHARED_SECRET') return 'shh'; throw new Error(k); }
    },
    auth: AuthSecurity,
    dashAuth: { verify: (t) => { if (!verifyOk || t !== 'good-token') throw new Error('UNAUTHORIZED: Silakan masuk dengan PIN.'); return true; } },
    calc: FinancialCalculator,
    utils: Utils,
    fetch: (url, options) => { fetchCalls.push({ url, options }); sent.push(JSON.parse(options.payload)); return fetchResponse; },
    triggers,
    props,
    today: () => TODAY
  };
});

const enable = (extra = {}) => repos.Settings.setValues(Object.assign({
  report_enabled: 'TRUE', report_time: '21:00', report_day: 'today', alerts_enabled: 'TRUE', notify_channel: 'slack', notify_target: 'C0ALERTS1'
}, extra));

describe('date helpers', () => {
  test('Indonesian report date and day shifting across months', () => {
    assert.equal(formatReportDate('2026-11-28'), 'Sabtu, 28 Nov 2026');
    assert.equal(shiftDate('2026-12-01', -1), '2026-11-30');
    assert.equal(shiftDate('2027-01-01', -1), '2026-12-31');
  });
});

describe('settings', () => {
  test('defaults when the Settings sheet has no notification keys', () => {
    assert.deepEqual(NotificationService.getSettings(), {
      report_enabled: false, report_time: '21:00', report_day: 'today', alerts_enabled: true, notify_channel: 'slack', notify_target: ''
    });
  });

  test('save requires a session, validates, stores, and installs one trigger at the chosen time', () => {
    assert.throws(() => saveNotificationSettings('bad', {}), /UNAUTHORIZED/);
    const res = saveNotificationSettings('good-token', {
      report_enabled: true, report_time: '07:30', report_day: 'yesterday', alerts_enabled: true, notify_channel: 'slack', notify_target: 'C0ALERTS1'
    });
    assert.deepEqual(res.schedule, { scheduled: true, time: '07:30' });
    assert.equal(triggers.list.length, 1);
    assert.deepEqual(triggers.list[0].spec, { everyDays: 1, hour: 7, minute: 30, tz: 'Asia/Jakarta' });
    assert.equal(NotificationService.getSettings().report_day, 'yesterday');

    // Saving again replaces, never duplicates, the trigger; disabling removes it.
    saveNotificationSettings('good-token', { ...res.settings, report_time: '21:00' });
    assert.equal(triggers.list.length, 1);
    assert.equal(triggers.list[0].spec.hour, 21);
    saveNotificationSettings('good-token', { ...res.settings, report_enabled: false });
    assert.equal(triggers.list.filter(t => t.getHandlerFunction() === REPORT_TRIGGER_HANDLER).length, 0);
  });

  test('rejects bad time, period, channel and Slack target; requires a target when enabled', () => {
    const base = { report_enabled: true, report_time: '21:00', report_day: 'today', alerts_enabled: true, notify_channel: 'slack', notify_target: 'C0ALERTS1' };
    assert.throws(() => NotificationService.validateSettings({ ...base, report_time: '21:15' }), /HH:00 atau HH:30/);
    assert.throws(() => NotificationService.validateSettings({ ...base, report_time: '25:00' }), /HH:00/);
    assert.throws(() => NotificationService.validateSettings({ ...base, report_day: 'week' }), /Periode/);
    assert.throws(() => NotificationService.validateSettings({ ...base, notify_channel: 'telegram' }), /hanya Slack/);
    assert.throws(() => NotificationService.validateSettings({ ...base, notify_target: '#general' }), /tidak valid/);
    assert.throws(() => NotificationService.validateSettings({ ...base, notify_target: '' }), /Isi ID channel/);
    assert.ok(NotificationService.validateSettings({ ...base, report_enabled: false, alerts_enabled: false, notify_target: '' }));
  });
});

describe('daily report', () => {
  test('summarizes the day with category totals, over-limit marker and month vs budget', () => {
    addTxn('t1', TODAY, 'expense', 'cat_food', 70000);
    addTxn('t2', TODAY, 'expense', 'cat_food', 45000);
    addTxn('t3', TODAY, 'expense', 'cat_transport', 20000);
    addTxn('t4', TODAY, 'income', 'cat_salary', 9300000);
    addTxn('t5', TODAY, 'transfer', '', 500000);
    addTxn('t6', TODAY, 'expense', 'cat_food', 999000, 'reversed');
    addTxn('t7', '2026-11-02', 'expense', 'cat_food', 300000);
    const text = NotificationService.buildDailyReport(TODAY);
    assert.match(text, /Laporan harian — Sabtu, 28 Nov 2026/);
    assert.match(text, /Pengeluaran: \*Rp135\.000\* · Pemasukan: Rp9\.300\.000 · 5 transaksi/);
    assert.match(text, /• Food & Beverage — Rp115\.000 ⚠️ lewat batas Rp100\.000/);
    assert.match(text, /• Transportation — Rp20\.000$/m);
    assert.match(text, /Bulan ini: Rp435\.000 dari anggaran Rp1\.000\.000 \(44%\)/);
    assert.doesNotMatch(text, /999/);
  });

  test('empty day still reports, so the owner is reminded to log', () => {
    assert.match(NotificationService.buildDailyReport(TODAY), /Belum ada transaksi tercatat/);
  });

  test('trigger run sends once per date, signed for the Worker', () => {
    enable();
    assert.deepEqual(runDailyReport(), { sent: true, date: TODAY });
    assert.deepEqual(runDailyReport(), { sent: false, reason: 'already_sent', date: TODAY });
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'https://gw.example.workers.dev/internal/notify');
    const env = sent[0];
    assert.equal(env.payload.action, 'notify');
    assert.equal(env.payload.notification.target, 'C0ALERTS1');
    const expected = AuthSecurity.computeHmacSha256(AuthSecurity.buildSignatureString(env.version, env.timestamp, env.nonce, env.payload), 'shh');
    assert.equal(env.signature, expected);
  });

  test('"yesterday" period reports the previous date', () => {
    enable({ report_day: 'yesterday' });
    assert.equal(runDailyReport().date, '2026-11-27');
  });

  test('disabled report does nothing; failed delivery is not marked as sent', () => {
    assert.deepEqual(runDailyReport(), { sent: false, reason: 'disabled' });
    enable();
    fetchResponse = { status: 502, body: '{"ok":false,"error":"Slack: not_in_channel"}' };
    assert.throws(() => runDailyReport(), /NOTIFY_FAILED: Slack: not_in_channel/);
    fetchResponse = { status: 200, body: '{"ok":true}' };
    assert.equal(runDailyReport().sent, true);
  });

  test('missing GATEWAY_URL gives a clear setup error', () => {
    enable();
    gatewayUrl = '';
    assert.throws(() => runDailyReport(), /GATEWAY_URL belum diisi/);
  });

  test('test button requires a session and a saved target', () => {
    assert.throws(() => sendTestReport('bad'), /UNAUTHORIZED/);
    assert.throws(() => sendTestReport('good-token'), /Isi dan simpan ID channel/);
    enable();
    assert.equal(sendTestReport('good-token').sent, true);
    assert.equal(sent[0].payload.notification.kind, 'daily_report_test');
  });
});

describe('daily-limit alerts', () => {
  test('alerts exactly when the category total crosses the limit', () => {
    const a = addTxn('t1', TODAY, 'expense', 'cat_food', 60000);
    assert.deepEqual(NotificationService.checkDailyLimits([a]), []);
    const b = addTxn('t2', TODAY, 'expense', 'cat_food', 50000);
    const alerts = NotificationService.checkDailyLimits([b]);
    assert.equal(alerts.length, 1);
    assert.match(alerts[0], /Food & Beverage: Rp110\.000 hari ini \(batas Rp100\.000, lebih Rp10\.000\)/);
    const c = addTxn('t3', TODAY, 'expense', 'cat_food', 5000);
    assert.deepEqual(NotificationService.checkDailyLimits([c]), [], 'already over: no repeat alert');
  });

  test('exactly at the limit is not over', () => {
    const a = addTxn('t1', TODAY, 'expense', 'cat_food', 100000);
    assert.deepEqual(NotificationService.checkDailyLimits([a]), []);
  });

  test('multi-transaction message counts the batch once', () => {
    const a = addTxn('t1', TODAY, 'expense', 'cat_food', 60000);
    const b = addTxn('t2', TODAY, 'expense', 'cat_food', 60000);
    assert.equal(NotificationService.checkDailyLimits([a, b]).length, 1);
  });

  test('no alert for income, transfers, reversed, categories without limit, or other days\' totals', () => {
    assert.deepEqual(NotificationService.checkDailyLimits([addTxn('i', TODAY, 'income', 'cat_salary', 900000)]), []);
    assert.deepEqual(NotificationService.checkDailyLimits([addTxn('x', TODAY, 'transfer', '', 900000)]), []);
    assert.deepEqual(NotificationService.checkDailyLimits([addTxn('r', TODAY, 'expense', 'cat_food', 900000, 'reversed')]), []);
    assert.deepEqual(NotificationService.checkDailyLimits([addTxn('n', TODAY, 'expense', 'cat_transport', 900000)]), []);
    addTxn('old', '2026-11-27', 'expense', 'cat_food', 90000);
    assert.deepEqual(NotificationService.checkDailyLimits([addTxn('t', TODAY, 'expense', 'cat_food', 20000)]), []);
  });

  test('back-dated expense names the date', () => {
    const a = addTxn('t1', '2026-11-26', 'expense', 'cat_food', 150000);
    assert.match(NotificationService.checkDailyLimits([a])[0], /pada Kamis, 26 Nov 2026/);
  });

  test('alertNotifications respects the switch and target', () => {
    assert.deepEqual(NotificationService.alertNotifications(['x']), []);
    enable();
    assert.deepEqual(NotificationService.alertNotifications(['x']), [{ channel: 'slack', target: 'C0ALERTS1', text: 'x', kind: 'daily_limit_alert' }]);
    enable({ alerts_enabled: 'FALSE' });
    assert.deepEqual(NotificationService.alertNotifications(['x']), []);
  });
});

describe('ApiHandler integration', () => {
  function handlerWith(notifications) {
    return new ApiHandler({
      repositories: {
        Accounts: { listActive: () => [{ account_id: 'acc_bca', account_name: 'BCA', is_active: true }] },
        Categories: { listActive: () => [{ category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true }] },
        ProcessedEvents: { getEvent: () => null }
      },
      gemini: { extractFromText: () => ({ intent: 'create_transaction', needs_clarification: false, transactions: [{ type: 'expense', amount: 150000, category_id: 'cat_food', account_id: 'acc_bca', description: 'Makan', date: TODAY, confidence: 0.95 }] }) },
      transactionService: { createTransaction: (t) => ({ transaction: Object.assign({ transaction_id: 'txn1', status: 'confirmed' }, t) }) },
      notifications
    });
  }
  const event = { channel: 'slack', event_id: 'Ev1', text: 'makan 150rb pakai bca' };

  test('alerts are returned as notifications when a target is configured', () => {
    const res = handlerWith({
      checkDailyLimits: () => ['⚠️ lewat'],
      getSettings: () => ({ alerts_enabled: true }),
      alertNotifications: (a) => a.map(text => ({ channel: 'slack', target: 'C0ALERTS1', text }))
    }).processEvent(event, 'corr1');
    assert.equal(res.success, true);
    assert.deepEqual(res.data.notifications, [{ channel: 'slack', target: 'C0ALERTS1', text: '⚠️ lewat' }]);
    assert.doesNotMatch(res.data.reply.text, /lewat/);
  });

  test('without a target the alert is appended to the chat reply', () => {
    const res = handlerWith({
      checkDailyLimits: () => ['⚠️ lewat'],
      getSettings: () => ({ alerts_enabled: true }),
      alertNotifications: () => []
    }).processEvent(event, 'corr1');
    assert.match(res.data.reply.text, /⚠️ lewat$/);
  });

  test('a failing limit check never breaks the saved-transaction reply', () => {
    const res = handlerWith({ checkDailyLimits: () => { throw new Error('sheet down'); } }).processEvent(event, 'corr1');
    assert.equal(res.success, true);
    assert.equal(res.data.status, 'saved');
    assert.deepEqual(res.data.notifications, []);
  });
});
