/**
 * Payday / monitoring period cycle across Utils, SettingsService, DashboardService,
 * ReportService, NotificationService, and SlashCommandService.
 */
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Repos = require('../src/Repositories.js');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const Utils = require('../src/Utils.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const DashboardService = require('../src/DashboardService.js');
const { ReportService } = require('../src/ReportService.js');
const { NotificationService } = require('../src/NotificationService.js');
const { SlashCommandService } = require('../src/SlashCommandService.js');
const { SettingsService, getSettings, savePeriodSettings } = require('../src/SettingsService.js');

const PIN = '480913';
const TODAY = '2026-11-28';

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

describe('Utils.Periods', () => {
  test('monthly mode and payday day=1 match calendar months', () => {
    assert.deepEqual(Utils.Periods.getRange('2026-02', { mode: 'monthly', payday_day: 25 }), {
      month: '2026-02', from: '2026-02-01', to: '2026-02-28', days: 28, mode: 'monthly', payday_day: 25
    });
    assert.deepEqual(Utils.Periods.getRange('2024-02', { mode: 'payday', payday_day: 1 }), {
      month: '2024-02', from: '2024-02-01', to: '2024-02-29', days: 29, mode: 'payday', payday_day: 1
    });
    assert.equal(Utils.Periods.periodForDate('2026-11-28', { mode: 'monthly', payday_day: 25 }), '2026-11');
  });

  test('payday day=25 names period by ending month and crosses years cleanly', () => {
    const cfg = { mode: 'payday', payday_day: 25 };
    assert.deepEqual(Utils.Periods.getRange('2026-12', cfg), {
      month: '2026-12', from: '2026-11-25', to: '2026-12-24', days: 30, mode: 'payday', payday_day: 25
    });
    assert.deepEqual(Utils.Periods.getRange('2026-01', cfg), {
      month: '2026-01', from: '2025-12-25', to: '2026-01-24', days: 31, mode: 'payday', payday_day: 25
    });
    assert.equal(Utils.Periods.periodForDate('2026-11-24', cfg), '2026-11');
    assert.equal(Utils.Periods.periodForDate('2026-11-25', cfg), '2026-12');
    assert.equal(Utils.Periods.periodForDate('2026-12-24', cfg), '2026-12');
    assert.equal(Utils.Periods.periodForDate('2026-12-25', cfg), '2027-01');
  });

  test('payday day=31 clamps to month length with zero gaps or overlaps across a full year', () => {
    const cfg = { mode: 'payday', payday_day: 31 };
    const feb = Utils.Periods.getRange('2026-02', cfg);
    const mar = Utils.Periods.getRange('2026-03', cfg);
    const apr = Utils.Periods.getRange('2026-04', cfg);
    assert.deepEqual([feb.from, feb.to], ['2026-01-31', '2026-02-27']);
    assert.deepEqual([mar.from, mar.to], ['2026-02-28', '2026-03-30']);
    assert.deepEqual([apr.from, apr.to], ['2026-03-31', '2026-04-29']);
    assert.equal(Utils.Periods.periodForDate('2026-02-27', cfg), '2026-02');
    assert.equal(Utils.Periods.periodForDate('2026-02-28', cfg), '2026-03');
  });
});

describe('Payday period integration across services', () => {
  let sheets, repos, token, audits, sent, props, geminiCalls;

  const addTxn = (id, date, type, cat, amount, opts = {}) =>
    sheets.Transactions.data.push([
      id, date, type, cat, amount, opts.account || 'acc_bca', opts.to || '',
      opts.desc || id, opts.status || 'confirmed', opts.created_at || `${date}T10:00:00Z`
    ]);

  beforeEach(() => {
    sheets = {
      Transactions: sheet(['transaction_id', 'date', 'type', 'category_id', 'amount', 'account_id', 'to_account_id', 'description', 'status', 'created_at']),
      Accounts: sheet(['account_id', 'account_name', 'account_type', 'is_active'], [
        ['acc_bca', 'BCA', 'bank', true],
        ['acc_bri', 'BRI', 'bank', true]
      ]),
      Categories: sheet(['category_id', 'category_name', 'category_type', 'is_active', 'daily_limit'], [
        ['cat_food', 'Makan', 'expense', true, 100000],
        ['cat_salary', 'Gaji', 'income', true, 0]
      ]),
      Budgets: sheet(['budget_id', 'month', 'category_id', 'planned_amount'], [
        ['bgt_2026-12_cat_food', '2026-12', 'cat_food', 1000000],
        ['bgt_2026-11_cat_food', '2026-11', 'cat_food', 800000]
      ]),
      Settings: sheet(['setting_key', 'setting_value', 'description', 'updated_at']),
      AiReviews: sheet(['review_id', 'month', 'scope', 'days_counted', 'summary', 'highlights_json', 'suggestions_json', 'source', 'generated_at'])
    };
    const adapter = { getSheetByName: (n) => sheets[n] };
    audits = [];
    repos = {
      Transactions: new Repos.TransactionRepository({ sheetAdapter: adapter }),
      Accounts: new Repos.AccountRepository({ sheetAdapter: adapter }),
      Categories: new Repos.CategoryRepository({ sheetAdapter: adapter }),
      Budgets: new Repos.BudgetRepository({ sheetAdapter: adapter }),
      Settings: new Repos.SettingsRepository({ sheetAdapter: adapter }),
      AiReviews: new Repos.AiReviewRepository({ sheetAdapter: adapter }),
      AuditLogs: { log: (...args) => audits.push(args) }
    };

    let secret = null;
    DashboardAuth.deps = {
      config: { get: (n) => (n === 'DASHBOARD_PIN' ? PIN : null) },
      auth: AuthSecurity,
      cache: null,
      getSecret: () => secret,
      setSecret: (v) => { secret = v; },
      setPin: () => {},
      randomHex: () => 'f'.repeat(64)
    };
    token = DashboardAuth.login(PIN).token;

    sent = [];
    const store = {};
    props = { getProperty: (k) => store[k] || null, setProperty: (k, v) => { store[k] = v; } };
    geminiCalls = [];

    SettingsService.repos = repos;
    SettingsService.notifications = {
      getSettings: () => NotificationService.getSettings(),
      status: () => ({ trigger_installed: false, gateway_configured: true, last_report_date: null })
    };
    DashboardService.setRepositories(repos);
    DashboardService.OverviewCache.cache = null;
    ReportService.deps = {
      repos,
      calc: FinancialCalculator,
      utils: Utils,
      today: () => TODAY,
      gemini: () => ({ generateReview: (f) => { geminiCalls.push(f); return { summary: 'Terjaga.', highlights: [], suggestions: ['Lanjutkan'] }; } })
    };
    NotificationService.deps = {
      repos,
      reports: ReportService,
      config: { get: (k) => (k === 'GATEWAY_URL' ? 'https://gw.example.workers.dev' : null), require: () => 'shh' },
      auth: AuthSecurity,
      dashAuth: DashboardAuth,
      calc: FinancialCalculator,
      utils: Utils,
      fetch: (_url, opts) => { sent.push(JSON.parse(opts.payload)); return { status: 200, body: '{"ok":true}' }; },
      triggers: null,
      props,
      today: () => TODAY
    };
    SlashCommandService.deps = { repos, reports: ReportService, notifications: NotificationService, utils: Utils };
  });

  afterEach(() => {
    SettingsService.repos = null;
    SettingsService.notifications = null;
    DashboardAuth.deps = null;
    DashboardService.setRepositories(null);
    DashboardService.OverviewCache.cache = undefined;
    ReportService.deps = null;
    NotificationService.deps = null;
    SlashCommandService.deps = null;
  });

  test('SettingsService validates, persists with apostrophe, audits, and returns period config', () => {
    assert.throws(() => savePeriodSettings('bad', { mode: 'payday', payday_day: 25 }), /UNAUTHORIZED/);
    assert.throws(() => savePeriodSettings(token, { mode: 'weekly', payday_day: 25 }), /Mode periode/);
    assert.throws(() => savePeriodSettings(token, { mode: 'payday', payday_day: 0 }), /1 sampai 31/);
    assert.throws(() => savePeriodSettings(token, { mode: 'payday', payday_day: 32 }), /1 sampai 31/);

    assert.deepEqual(getSettings(token).period, { mode: 'monthly', payday_day: 25 });
    const saved = savePeriodSettings(token, { mode: 'payday', payday_day: 25 });
    assert.deepEqual(saved, { mode: 'payday', payday_day: 25 });
    assert.deepEqual(getSettings(token).period, { mode: 'payday', payday_day: 25 });
    assert.equal(audits[0][0], 'settings');
    assert.equal(audits[0][1], 'period');
  });

  test('Dashboard overview, report, and AI review align with payday cycle (25 Nov–24 Des = Des)', () => {
    savePeriodSettings(token, { mode: 'payday', payday_day: 25 });
    addTxn('prev_last', '2026-11-24', 'expense', 'cat_food', 90000); // belongs to 2026-11
    addTxn('prev_cmp', '2026-10-26', 'expense', 'cat_food', 50000);  // day 2 of 2026-11 (25 Okt–24 Nov)
    addTxn('prev_late', '2026-11-10', 'expense', 'cat_food', 999000); // outside first 4 days of 2026-11
    addTxn('cur_salary', '2026-11-25', 'income', 'cat_salary', 10000000, { created_at: '2026-11-25T09:00:00Z' });
    addTxn('cur_food1', '2026-11-25', 'expense', 'cat_food', 60000, { created_at: '2026-11-25T12:00:00Z' });
    addTxn('cur_food2', '2026-11-28', 'expense', 'cat_food', 40000);
    addTxn('cur_xfer', '2026-11-26', 'transfer', '', 500000, { to: 'acc_bri' });
    addTxn('cur_rev', '2026-11-27', 'expense', 'cat_food', 777000, { status: 'reversed' });

    // Omitting month selects active period 2026-12 on TODAY = 2026-11-28
    const ov = DashboardService.getOverview(token, {});
    assert.equal(ov.month, '2026-12');
    assert.deepEqual(ov.period, { mode: 'payday', payday_day: 25, from: '2026-11-25', to: '2026-12-24', days: 30 });
    assert.equal(ov.summary.summary.total_income, 10000000);
    assert.equal(ov.summary.summary.total_expense, 100000);
    assert.equal(ov.summary.budget_progress[0].planned_amount, 1000000);
    assert.equal(ov.summary.budget_progress[0].actual_spending, 100000);
    assert.deepEqual(ov.transactions.items.map(t => t.transaction_id), ['cur_food2', 'cur_rev', 'cur_xfer', 'cur_food1', 'cur_salary']);

    // Report for 2026-12 is current (not future!), counts 4 days (25..28 Nov), compares against 25..28 Okt
    const rpt = DashboardService.getReport(token, { period: 'month', month: '2026-12' });
    assert.equal(rpt.month, '2026-12');
    assert.equal(rpt.period_mode, 'payday');
    assert.equal(rpt.period_from, '2026-11-25');
    assert.equal(rpt.period_to, '2026-12-24');
    assert.equal(rpt.counted_to, '2026-11-28');
    assert.equal(rpt.is_month_to_date, true);
    assert.equal(rpt.days_counted, 4);
    assert.equal(rpt.days_in_month, 30);
    assert.equal(rpt.previous.total_expense, 50000);
    assert.equal(rpt.previous.expense_change_pct, 100);

    // AI review key includes payday day so monthly vs payday reviews never collide
    const rev = DashboardService.getMonthlyReview(token, { month: '2026-12' });
    assert.equal(rev.period_mode, 'payday');
    assert.equal(rev.period_from, '2026-11-25');
    assert.equal(rev.counted_to, '2026-11-28');
    assert.equal(sheets.AiReviews.data[1][0], '2026-12:p25:mtd');
    assert.match(geminiCalls[0].bulan, /2026-11-25 s\.d\. 2026-12-24/);
  });

  test('Daily report, monthly trigger, and /numi slash commands reflect payday cycle', () => {
    savePeriodSettings(token, { mode: 'payday', payday_day: 25 });
    repos.Settings.setValues({
      notify_channel: 'slack',
      notify_target: 'C0ALERTS1',
      monthly_enabled: 'TRUE',
      monthly_day: '25',
      monthly_time: '08:00',
      monthly_ai: 'FALSE'
    });
    addTxn('prev', '2026-11-10', 'expense', 'cat_food', 200000);
    addTxn('cur1', '2026-11-25', 'expense', 'cat_food', 150000);
    addTxn('cur2', '2026-11-28', 'expense', 'cat_food', 50000);

    const daily = NotificationService.buildDailyReport(TODAY);
    assert.match(daily, /Periode ini \(25 Nov–24 Des\): Rp200\.000 dari anggaran Rp1\.000\.000 \(20%\)/);

    const slashBulan = SlashCommandService.handle({ text: 'bulan' });
    assert.match(slashBulan, /Desember 2026\* \(25 Nov–28 Nov\) · hari ke-4\/30/);
    assert.match(slashBulan, /Pengeluaran: \*Rp200\.000\*/);

    const slashBudget = SlashCommandService.handle({ text: 'budget' });
    assert.match(slashBudget, /Anggaran Desember 2026\* \(25 Nov–28 Nov\) · hari ke-4\/30/);
    assert.match(slashBudget, /Makan — 20% · Rp200\.000 \/ Rp1\.000\.000 · sisa Rp800\.000/);

    const slashPrev = SlashCommandService.handle({ text: 'bulan lalu' });
    assert.match(slashPrev, /Rekap periode — November 2026\* \(25 Okt–24 Nov\)/);
    assert.match(slashPrev, /Pengeluaran: \*Rp200\.000\*/);

    // On payday Dec 25, monthly report runs for the just-completed 2026-12 period (25 Nov–24 Des)
    NotificationService.deps.today = () => '2026-12-25';
    ReportService.deps.today = () => '2026-12-25';
    const res = NotificationService.runMonthlyReport();
    assert.equal(res.sent, true);
    assert.equal(res.month, '2026-12');
    assert.match(sent[0].payload.notification.text, /Rekap periode — Desember 2026\* \(25 Nov–24 Des\)/);
  });
});
