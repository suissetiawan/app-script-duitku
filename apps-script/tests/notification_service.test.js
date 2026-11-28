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
const { ReportService } = require('../src/ReportService.js');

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

let sheets, repos, sent, props, triggers, fetchCalls, fetchResponse, gatewayUrl, verifyOk, geminiCalls, geminiImpl;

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
      onMonthDay: (n) => { t.spec.monthDay = n; return chain; },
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

  geminiCalls = [];
  geminiImpl = () => ({ summary: 'Bulan ini cukup terkendali.', highlights: ['Makan naik'], suggestions: ['Batasi jajan kopi'] });
  ReportService.deps = {
    repos,
    calc: FinancialCalculator,
    utils: Utils,
    gemini: () => ({ generateReview: (facts) => { geminiCalls.push(facts); return geminiImpl(facts); } }),
    cache: null,
    dataVersion: () => '1',
    today: () => TODAY
  };
  NotificationService.deps = {
    repos,
    reports: ReportService,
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
      report_enabled: false, report_time: '21:00', report_day: 'today', alerts_enabled: true, notify_channel: 'slack', notify_target: '',
      monthly_enabled: false, monthly_day: 1, monthly_time: '08:00', monthly_ai: true
    });
  });

  test('save requires a session, validates, stores, and installs one trigger at the chosen time', () => {
    assert.throws(() => saveNotificationSettings('bad', {}), /UNAUTHORIZED/);
    const res = saveNotificationSettings('good-token', {
      report_enabled: true, report_time: '07:30', report_day: 'yesterday', alerts_enabled: true, notify_channel: 'slack', notify_target: 'C0ALERTS1'
    });
    assert.deepEqual(res.schedule, { scheduled: true, time: '07:30', monthly: { scheduled: false } });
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
    assert.match(text, /ringkasan uangmu — \*Sabtu, 28 Nov 2026\*/);
    assert.match(text, /Pengeluaran: \*Rp135\.000\* · Pemasukan: Rp9\.300\.000 · 5 transaksi/);
    assert.match(text, /• Food & Beverage — Rp115\.000 👀 lewat batas Rp100\.000/);
    assert.match(text, /• Transportation — Rp20\.000$/m);
    assert.match(text, /Bulan ini: Rp435\.000 dari anggaran Rp1\.000\.000 \(44%\)/);
    assert.doesNotMatch(text, /999/);
  });

  test('empty day still reports, so the owner is reminded to log', () => {
    assert.match(NotificationService.buildDailyReport(TODAY), /Belum ada transaksi yang tercatat/);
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
    assert.match(alerts[0], /Food & Beverage sudah lewat batas harian\* — Rp110\.000 hari ini \(batas Rp100\.000, lebih Rp10\.000\)/);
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

describe('monthly report', () => {
  const enableMonthly = (extra = {}) => enable(Object.assign({ monthly_enabled: 'TRUE', monthly_day: '1', monthly_time: '08:00', monthly_ai: 'TRUE' }, extra));

  test('settings: monthly fields validate, persist, and install a monthly trigger next to the daily one', () => {
    const base = { report_enabled: true, report_time: '21:00', report_day: 'today', alerts_enabled: true, notify_channel: 'slack', notify_target: 'C0ALERTS1' };
    assert.throws(() => NotificationService.validateSettings({ ...base, monthly_day: 29 }), /1 sampai 28/);
    assert.throws(() => NotificationService.validateSettings({ ...base, monthly_day: 0 }), /1 sampai 28/);
    assert.throws(() => NotificationService.validateSettings({ ...base, monthly_time: '08:30' }), /jam bulat/);
    assert.throws(() => NotificationService.validateSettings({ ...base, report_enabled: false, alerts_enabled: false, monthly_enabled: true, notify_target: '' }), /Isi ID channel/);

    const res = saveNotificationSettings('good-token', { ...base, monthly_enabled: true, monthly_day: 3, monthly_time: '09:00', monthly_ai: false });
    assert.deepEqual(res.schedule.monthly, { scheduled: true, day: 3, time: '09:00' });
    const monthly = triggers.list.find(t => t.getHandlerFunction() === 'runMonthlyReport');
    assert.deepEqual(monthly.spec, { monthDay: 3, hour: 9, tz: 'Asia/Jakarta' });
    assert.equal(triggers.list.length, 2);
    const stored = NotificationService.getSettings();
    assert.equal(stored.monthly_day, 3);
    assert.equal(stored.monthly_ai, false);

    // An older dashboard that does not send monthly fields keeps the stored ones.
    saveNotificationSettings('good-token', base);
    assert.equal(NotificationService.getSettings().monthly_enabled, true);
    assert.equal(triggers.list.length, 2, 'saving again replaces, never duplicates');

    saveNotificationSettings('good-token', { ...base, monthly_enabled: false });
    assert.equal(triggers.list.filter(t => t.getHandlerFunction() === 'runMonthlyReport').length, 0);
  });

  test('facts: totals, per-category change vs last month, budgets, over-limit days, daily average', () => {
    addTxn('a', '2026-10-05', 'expense', 'cat_food', 400000);
    addTxn('b', '2026-10-06', 'expense', 'cat_transport', 100000);
    addTxn('c', '2026-11-03', 'expense', 'cat_food', 150000); // over the 100k daily limit
    addTxn('d', '2026-11-04', 'expense', 'cat_food', 450000);
    addTxn('e', '2026-11-05', 'expense', 'cat_transport', 150000);
    addTxn('f', '2026-11-25', 'income', 'cat_salary', 9000000);
    addTxn('g', '2026-11-26', 'transfer', '', 2000000);
    addTxn('h', '2026-11-27', 'expense', 'cat_food', 999999, 'reversed');
    ReportService.deps.today = () => '2026-12-01';
    const f = ReportService.monthlyFacts('2026-11');
    assert.equal(f.is_month_to_date, false);
    assert.equal(f.total_expense, 750000);
    assert.equal(f.total_income, 9000000);
    assert.equal(f.net_cash_flow, 8250000);
    assert.equal(f.savings_rate_pct, 92);
    assert.equal(f.daily_average_expense, 25000); // 750000 / 30 days
    assert.equal(f.previous.expense_change_pct, 50); // 500k → 750k
    const food = f.categories.find(c => c.category_id === 'cat_food');
    assert.deepEqual([food.amount, food.previous_amount, food.change_pct, food.share_pct], [600000, 400000, 50, 80]);
    assert.deepEqual(f.budgets[0], { category_id: 'cat_food', category_name: 'Food & Beverage', planned: 1000000, actual: 600000, remaining: 400000, used_pct: 60, is_over: false });
    assert.deepEqual(f.over_limit_days, [{ category_name: 'Food & Beverage', days: 2 }]);
    assert.equal(f.top_expenses[0].amount, 450000);
  });

  test('current month compares month-to-date with the same days of last month', () => {
    addTxn('a', '2026-10-10', 'expense', 'cat_food', 100000);
    addTxn('b', '2026-10-30', 'expense', 'cat_food', 900000); // after day 28: excluded from comparison
    addTxn('c', '2026-11-10', 'expense', 'cat_food', 150000);
    const f = ReportService.monthlyFacts('2026-11'); // TODAY = 2026-11-28
    assert.equal(f.is_month_to_date, true);
    assert.equal(f.days_counted, 28);
    assert.equal(f.previous.total_expense, 100000);
    assert.equal(f.previous.expense_change_pct, 50);
    assert.match(ReportService.formatMonthly(f, null), /November 2026\* — sampai tanggal 28/);
  });

  test('AI only receives aggregates, never descriptions or accounts, and its text is sanitized', () => {
    addTxn('rahasia-merchant', '2026-11-03', 'expense', 'cat_food', 150000);
    geminiImpl = () => ({
      summary: 'Hemat <!channel> bulan ini @here',
      highlights: ['a', 'b', 'c', 'd'],
      suggestions: ['x'.repeat(500)]
    });
    const r = ReportService.buildMonthly('2026-11', { withAi: true });
    const sentToAi = JSON.stringify(geminiCalls[0]);
    assert.doesNotMatch(sentToAi, /rahasia-merchant|acc_bca|description/);
    assert.match(sentToAi, /Food & Beverage/);
    assert.equal(r.review.summary, 'Hemat bulan ini here');
    assert.equal(r.review.highlights.length, 3);
    assert.equal(r.review.suggestions[0].length, 260);
    assert.match(r.text, /🤖 \*Review\*/);
    assert.match(r.text, /💡 \*Saran\*/);
  });

  test('a Gemini failure still sends the numbers, with a short note', () => {
    addTxn('a', '2026-11-03', 'expense', 'cat_food', 150000);
    geminiImpl = () => { throw new Error('Gemini API error (HTTP 429): RESOURCE_EXHAUSTED'); };
    const r = ReportService.buildMonthly('2026-11', { withAi: true });
    assert.match(r.text, /Pengeluaran: \*Rp150\.000\*/);
    assert.match(r.text, /Review AI tidak tersedia: kuota Gemini habis/);
  });

  test('empty month and AI off: no Gemini call', () => {
    ReportService.buildMonthly('2026-11', { withAi: true });
    addTxn('a', '2026-11-03', 'expense', 'cat_food', 1000);
    ReportService.buildMonthly('2026-11', { withAi: false });
    assert.equal(geminiCalls.length, 0);
  });

  test('review is saved to the AiReviews sheet and reused until regenerated', () => {
    sheets.AiReviews = sheet(['review_id', 'month', 'scope', 'days_counted', 'summary', 'highlights_json', 'suggestions_json', 'source', 'generated_at']);
    repos.AiReviews = new Repos.AiReviewRepository({ sheetAdapter: { getSheetByName: (n) => sheets[n] } });
    addTxn('a', '2026-11-03', 'expense', 'cat_food', 1000);

    assert.equal(ReportService.savedReview('2026-11'), null);
    const first = ReportService.review('2026-11', { source: 'dashboard' });
    assert.equal(first.reused, false);
    assert.equal(sheets.AiReviews.data.length, 2);
    assert.equal(sheets.AiReviews.data[1][0], '2026-11:mtd');
    assert.equal(sheets.AiReviews.data[1][1], "'2026-11", 'month stored as text');

    // New transactions do not trigger a new Gemini call: the saved review is reused.
    addTxn('b', '2026-11-04', 'expense', 'cat_food', 5000);
    const again = ReportService.review('2026-11');
    assert.equal(again.reused, true);
    assert.equal(again.summary, first.summary);
    assert.deepEqual(again.suggestions, ['Batasi jajan kopi']);
    assert.equal(again.days_counted, 28);
    assert.equal(geminiCalls.length, 1);

    // Regenerate overwrites the same row.
    geminiImpl = () => ({ summary: 'Versi baru.', highlights: [], suggestions: ['Baru'] });
    assert.equal(ReportService.review('2026-11', { fresh: true }).reused, false);
    assert.equal(sheets.AiReviews.data.length, 2);
    assert.equal(ReportService.review('2026-11').summary, 'Versi baru.');
    assert.equal(geminiCalls.length, 2);

    // Once the month is over, the complete-month review is a separate row.
    ReportService.deps.today = () => '2026-12-01';
    assert.equal(ReportService.reviewId('2026-11'), '2026-11:full');
    assert.equal(ReportService.savedReview('2026-11'), null);
    ReportService.review('2026-11');
    assert.equal(sheets.AiReviews.data.length, 3);
  });

  test('a saved review is used by the monthly report and marked as saved', () => {
    sheets.AiReviews = sheet(['review_id', 'month', 'scope', 'days_counted', 'summary', 'highlights_json', 'suggestions_json', 'source', 'generated_at']);
    repos.AiReviews = new Repos.AiReviewRepository({ sheetAdapter: { getSheetByName: (n) => sheets[n] } });
    addTxn('a', '2026-11-03', 'expense', 'cat_food', 1000);
    ReportService.buildMonthly('2026-11', { withAi: true });
    const text = ReportService.buildMonthly('2026-11', { withAi: true }).text;
    assert.equal(geminiCalls.length, 1);
    assert.match(text, /\(tersimpan\)/);
    assert.match(text, /\/numi review baru/, 'scheduled report defaults to /numi');
  });

  test('missing AiReviews tab: review still works, just is not saved', () => {
    addTxn('a', '2026-11-03', 'expense', 'cat_food', 1000);
    repos.AiReviews = new Repos.AiReviewRepository({ sheetAdapter: { getSheetByName: () => null } });
    assert.equal(ReportService.review('2026-11').reused, false);
    assert.equal(ReportService.review('2026-11').reused, false);
    assert.equal(geminiCalls.length, 2);
  });

  test('trigger run reports the previous month once; failures are retried', () => {
    assert.deepEqual(NotificationService.runMonthlyReport(), { sent: false, reason: 'disabled' });
    enableMonthly();
    NotificationService.deps.today = () => '2026-12-01';
    ReportService.deps.today = () => '2026-12-01';
    fetchResponse = { status: 502, body: '{"ok":false,"error":"Slack: not_in_channel"}' };
    assert.throws(() => NotificationService.runMonthlyReport(), /NOTIFY_FAILED/);
    fetchResponse = { status: 200, body: '{"ok":true}' };
    const r = NotificationService.runMonthlyReport();
    assert.equal(r.sent, true);
    assert.equal(r.month, '2026-11');
    assert.deepEqual(NotificationService.runMonthlyReport(), { sent: false, reason: 'already_sent', month: '2026-11' });
    const n = sent[sent.length - 1].payload.notification;
    assert.equal(n.kind, 'monthly_report');
    assert.match(n.text, /Rekap bulanan — November 2026/);
  });

  test('January reports December of the previous year', () => {
    enableMonthly({ monthly_ai: 'FALSE' });
    NotificationService.deps.today = () => '2027-01-01';
    ReportService.deps.today = () => '2027-01-01';
    assert.equal(NotificationService.runMonthlyReport().month, '2026-12');
  });

  test('test button requires a session and a target', () => {
    assert.throws(() => NotificationService.sendTestMonthlyReport('bad'), /UNAUTHORIZED/);
    assert.throws(() => NotificationService.sendTestMonthlyReport('good-token'), /Isi dan simpan ID channel/);
    enableMonthly();
    assert.equal(NotificationService.sendTestMonthlyReport('good-token').month, '2026-10');
  });
});
