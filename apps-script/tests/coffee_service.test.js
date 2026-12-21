/**
 * Coffee tracker: detection rules, period stats, `/numi kopi`, and the dashboard RPC.
 * Real repositories over in-memory sheets and the real calculator; synthetic data only.
 */
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Repos = require('../src/Repositories.js');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const Utils = require('../src/Utils.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const { ReportService } = require('../src/ReportService.js');
const { NotificationService } = require('../src/NotificationService.js');
const { SlashCommandService, slashHelp } = require('../src/SlashCommandService.js');
const { CoffeeService, getCoffeeStats, saveCoffeeSettings } = require('../src/CoffeeService.js');

const TODAY = '2026-11-28'; // Saturday; previous comparable window is 2026-10-01..2026-10-28
const HEADERS = ['transaction_id', 'date', 'type', 'category_id', 'amount', 'account_id', 'to_account_id', 'description', 'merchant_name', 'status', 'created_at'];
const PIN = '480913';

function sheet(headers, rows = []) {
  const data = [headers, ...rows];
  return {
    data,
    getDataRange: () => ({ getValues: () => data.map(r => r.slice()) }),
    getLastRow: () => data.length,
    getLastColumn: () => headers.length
  };
}

let sheets, repos, token;
const add = (id, date, type, cat, amount, opts = {}) =>
  sheets.Transactions.data.push([id, date, type, cat, amount, opts.account || 'acc_bca', opts.to || '', opts.desc || id, opts.merchant || '', opts.status || 'confirmed', `${date}T${opts.time || '10:00:00'}Z`]);

function setup(settings = []) {
  sheets = {
    Transactions: sheet(HEADERS),
    Categories: sheet(['category_id', 'category_name', 'category_type', 'keywords', 'is_active', 'daily_limit'], [
      // Food keywords include "kopi" on purpose: category keywords must not make all of Food count as coffee.
      ['cat_food', 'Makan', 'expense', 'makan,minum,kopi', true, 0],
      ['cat_coffee', 'Kopi', 'expense', '', true, 0],
      ['cat_salary', 'Gaji', 'income', '', true, 0]
    ]),
    Accounts: sheet(['account_id', 'account_name', 'is_active'], [['acc_bca', 'BCA', true], ['acc_cc', 'Kartu', true]]),
    Budgets: sheet(['budget_id', 'month', 'category_id', 'planned_amount']),
    Settings: sheet(['setting_key', 'setting_value', 'description', 'updated_at'], settings)
  };
  const adapter = { getSheetByName: (n) => sheets[n] };
  repos = {
    Transactions: new Repos.TransactionRepository({ sheetAdapter: adapter }),
    Categories: new Repos.CategoryRepository({ sheetAdapter: adapter }),
    Accounts: new Repos.AccountRepository({ sheetAdapter: adapter }),
    Budgets: new Repos.BudgetRepository({ sheetAdapter: adapter }),
    Settings: new Repos.SettingsRepository({ sheetAdapter: adapter })
  };
  ReportService.deps = { repos, calc: FinancialCalculator, utils: Utils, cache: null, dataVersion: () => '1', today: () => TODAY, gemini: () => ({}) };
  NotificationService.deps = { repos, calc: FinancialCalculator, utils: Utils, reports: ReportService, today: () => TODAY };
  CoffeeService.deps = {
    repos, calc: FinancialCalculator, utils: Utils, reports: ReportService,
    formatMonth: require('../src/ReportService.js').formatReportMonth,
    verify: (t) => DashboardAuth.verify(t)
  };
  SlashCommandService.deps = { repos, reports: ReportService, notifications: NotificationService, coffee: CoffeeService, utils: Utils };
}

beforeEach(() => {
  let secret = null;
  DashboardAuth.deps = {
    config: { get: (n) => (n === 'DASHBOARD_PIN' ? PIN : null) }, auth: AuthSecurity, cache: null,
    getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'f'.repeat(64)
  };
  token = DashboardAuth.login(PIN).token;
  setup();
});

afterEach(() => {
  ReportService.deps = null;
  NotificationService.deps = null;
  SlashCommandService.deps = null;
  CoffeeService.deps = null;
  DashboardAuth.deps = null;
});

const txn = (o) => Object.assign({ status: 'confirmed', type: 'expense', amount: 18000, description: '', merchant_name: '', category_id: 'cat_food' }, o);
const catById = () => ({ cat_food: { category_id: 'cat_food', category_name: 'Makan' }, cat_coffee: { category_id: 'cat_coffee', category_name: 'Kopi' } });

describe('CoffeeService.isCoffeeTransaction', () => {
  const is = (o) => CoffeeService.isCoffeeTransaction(txn(o), catById());

  test('matches coffee words in description, merchant, or category name', () => {
    assert.equal(is({ description: 'Kopi susu' }), true);
    assert.equal(is({ description: 'ngopi sore' }), true);
    assert.equal(is({ description: 'Iced Latte' }), true);
    assert.equal(is({ description: 'beli', merchant_name: 'Starbucks' }), true);
    assert.equal(is({ description: 'jajan', category_id: 'cat_coffee' }), true);
  });

  test('does not match by category keywords, other drinks, or part of a longer word', () => {
    assert.equal(is({ description: 'Makan siang' }), false); // cat_food keywords contain "kopi"
    assert.equal(is({ description: 'Matcha latte' }), false);
    assert.equal(is({ description: 'fotokopi KTP' }), false);
    assert.equal(is({ description: 'Es teh' }), false);
  });

  test('only confirmed expenses with a positive integer amount count', () => {
    assert.equal(is({ description: 'Kopi', status: 'reversed' }), false);
    assert.equal(is({ description: 'Kopi', status: 'needs_review' }), false);
    assert.equal(is({ description: 'Kopi', type: 'income' }), false);
    assert.equal(is({ description: 'Bayar kartu kopi', type: 'transfer' }), false);
    assert.equal(is({ description: 'Kopi', amount: 0 }), false);
    assert.equal(is({ description: 'Kopi', amount: 18000.5 }), false);
    assert.equal(is({ description: 'Kopi', amount: '18000' }), false);
  });
});

describe('CoffeeService.stats', () => {
  test('totals, average, days, share, places, biggest and recent for the running period', () => {
    add('c1', '2026-11-03', 'expense', 'cat_food', 18000, { desc: 'Kopi susu', merchant: 'Fore' });
    add('c2', '2026-11-03', 'expense', 'cat_food', 22000, { desc: 'Latte', merchant: 'fore', time: '15:00:00' });
    add('c3', '2026-11-10', 'expense', 'cat_coffee', 35000, { desc: 'Americano', merchant: 'Starbucks' });
    add('c4', '2026-11-27', 'expense', 'cat_food', 15000, { desc: 'Kopi tubruk' });
    add('f1', '2026-11-05', 'expense', 'cat_food', 100000, { desc: 'Makan malam' });
    add('f2', '2026-12-01', 'expense', 'cat_food', 50000, { desc: 'Kopi besok' }); // outside the window

    const s = CoffeeService.stats('2026-11');
    assert.equal(s.total, 90000);
    assert.equal(s.count, 4);
    assert.equal(s.average, 22500);
    assert.equal(s.coffee_days, 3);
    assert.equal(s.days_counted, 28);
    assert.equal(s.daily_average, Math.round(90000 / 28));
    assert.equal(s.share_pct, Math.round((90000 / 190000) * 100));
    assert.equal(s.is_month_to_date, true);
    assert.equal(s.counted_to, TODAY);
    // Place names are grouped case-insensitively and the most frequent comes first.
    assert.deepEqual(s.places.map(p => [p.name, p.count, p.amount]), [['Fore', 2, 40000], ['Starbucks', 1, 35000]]);
    assert.equal(s.biggest.transaction_id, 'c3');
    assert.deepEqual(s.recent.map(r => r.transaction_id), ['c4', 'c3', 'c2', 'c1']);
    // One entry per day from the period start to today, zero-filled.
    assert.equal(s.daily.length, 28);
    assert.equal(s.daily[0].date, '2026-11-01');
    assert.equal(s.daily[s.daily.length - 1].date, TODAY);
    assert.equal(s.daily.find(d => d.date === '2026-11-03').amount, 40000);
    assert.equal(s.daily.find(d => d.date === '2026-11-04').amount, 0);
  });

  test('favorite is the most repeated menu, else the most visited place, never a one-off', () => {
    add('a', '2026-11-03', 'expense', 'cat_food', 18000, { desc: 'Iced Latte', merchant: 'Fore' });
    add('b', '2026-11-04', 'expense', 'cat_food', 18000, { desc: 'iced  latte', merchant: 'Kenangan' });
    add('c', '2026-11-05', 'expense', 'cat_food', 15000, { desc: 'Kopi tubruk', merchant: 'Kenangan' });
    let s = CoffeeService.stats('2026-11');
    assert.deepEqual(s.favorite, { kind: 'menu', name: 'Iced Latte', count: 2 }); // grouped ignoring case and spacing

    setup();
    add('d', '2026-11-03', 'expense', 'cat_food', 18000, { desc: 'Americano', merchant: 'Fore' });
    add('e', '2026-11-04', 'expense', 'cat_food', 20000, { desc: 'Cappuccino', merchant: 'fore' });
    s = CoffeeService.stats('2026-11');
    assert.deepEqual(s.favorite, { kind: 'place', name: 'Fore', count: 2 });

    setup();
    add('f', '2026-11-03', 'expense', 'cat_food', 18000, { desc: 'Americano', merchant: 'Fore' });
    assert.equal(CoffeeService.stats('2026-11').favorite, null);
    setup();
    assert.equal(CoffeeService.stats('2026-11').favorite, null);
  });

  test('compares with the same number of days of the previous period', () => {
    add('a', '2026-11-05', 'expense', 'cat_food', 30000, { desc: 'Kopi' });
    add('p1', '2026-10-05', 'expense', 'cat_food', 20000, { desc: 'Kopi' });
    add('p2', '2026-10-28', 'expense', 'cat_food', 20000, { desc: 'Kopi' }); // last comparable day
    add('p3', '2026-10-29', 'expense', 'cat_food', 90000, { desc: 'Kopi' }); // after day 28: excluded

    const s = CoffeeService.stats('2026-11');
    assert.equal(s.previous.month, '2026-10');
    assert.equal(s.previous.total, 40000);
    assert.equal(s.previous.count, 2);
    assert.equal(s.previous.change_pct, -25);
  });

  test('a finished period uses the whole previous period and has no month-to-date flag', () => {
    add('a', '2026-10-05', 'expense', 'cat_food', 30000, { desc: 'Kopi' });
    add('p', '2026-09-30', 'expense', 'cat_food', 10000, { desc: 'Kopi' });
    const s = CoffeeService.stats('2026-10');
    assert.equal(s.is_month_to_date, false);
    assert.equal(s.days_counted, 31);
    assert.equal(s.previous.total, 10000);
    assert.equal(s.previous.change_pct, 200);
  });

  test('empty period returns zeros, null change and no lists', () => {
    const s = CoffeeService.stats('2026-11');
    assert.equal(s.total, 0);
    assert.equal(s.count, 0);
    assert.equal(s.average, 0);
    assert.equal(s.share_pct, 0);
    assert.equal(s.previous.change_pct, null);
    assert.equal(s.biggest, null);
    assert.deepEqual(s.places, []);
    assert.deepEqual(s.recent, []);
    assert.ok(s.daily.every(d => d.amount === 0));
  });

  test('reversed rows and transfers are excluded and nothing changes the financial totals', () => {
    add('ok', '2026-11-05', 'expense', 'cat_food', 18000, { desc: 'Kopi susu' });
    add('rev', '2026-11-06', 'expense', 'cat_food', 18000, { desc: 'Kopi susu', status: 'reversed' });
    add('tr', '2026-11-07', 'transfer', '', 500000, { desc: 'Bayar kartu kopi', account: 'acc_bca', to: 'acc_cc' });
    add('inc', '2026-11-08', 'income', 'cat_salary', 900000, { desc: 'Jual kopi' });
    const rows = repos.Transactions.list({ from_date: '2026-11-01', to_date: TODAY });
    const before = JSON.stringify(FinancialCalculator.calculateSummary(rows));

    const s = CoffeeService.stats('2026-11');
    assert.equal(s.total, 18000);
    assert.equal(s.count, 1);
    // Coffee is part of expense, not on top of it, and reading it changes nothing.
    assert.equal(JSON.stringify(FinancialCalculator.calculateSummary(repos.Transactions.list({ from_date: '2026-11-01', to_date: TODAY }))), before);
    assert.equal(FinancialCalculator.calculateSummary(rows).total_expense, 18000);
  });

  test('payday period uses its own date window', () => {
    setup([['period_mode', 'payday', '', ''], ['payday_day', '25', '', '']]);
    add('in', '2026-11-26', 'expense', 'cat_food', 20000, { desc: 'Kopi' });
    add('out', '2026-11-24', 'expense', 'cat_food', 99000, { desc: 'Kopi' }); // belongs to period 2026-11
    const s = CoffeeService.stats('2026-12');
    assert.equal(s.period_from, '2026-11-25');
    assert.equal(s.total, 20000);
    assert.equal(s.count, 1);
  });
});

describe('getCoffeeStats (dashboard RPC)', () => {
  test('requires a valid session token', () => {
    assert.throws(() => getCoffeeStats('', {}), /UNAUTHORIZED/);
    assert.throws(() => getCoffeeStats('nope', { month: '2026-11' }), /UNAUTHORIZED/);
    assert.throws(() => getCoffeeStats(undefined), /UNAUTHORIZED/);
  });

  test('defaults to the running period; an invalid or future month falls back to it', () => {
    assert.equal(getCoffeeStats(token).month, '2026-11');
    assert.equal(getCoffeeStats(token, {}).month, '2026-11');
    assert.equal(getCoffeeStats(token, { month: '2027-03' }).month, '2026-11');
    assert.equal(getCoffeeStats(token, { month: '2026-13' }).month, '2026-11');
    assert.equal(getCoffeeStats(token, { month: "2026-11'; DROP" }).month, '2026-11');
    assert.equal(getCoffeeStats(token, { month: '2026-09' }).month, '2026-09');
  });

  test('response carries no raw notes or account data', () => {
    add('a', '2026-11-05', 'expense', 'cat_food', 18000, { desc: 'Kopi susu', merchant: 'Fore' });
    const json = JSON.stringify(getCoffeeStats(token, { month: '2026-11' }));
    assert.doesNotMatch(json, /acc_bca|notes|receipt/);
  });
});

describe('daily coffee tracker and budget', () => {
  // In-memory Settings with the same contract as SettingsRepository (values stored with a leading apostrophe).
  let store, audits;
  beforeEach(() => {
    store = {};
    audits = [];
    repos.Settings = {
      getMap: () => Object.fromEntries(Object.entries(store).map(([k, v]) => [k, v.replace(/^'/, '')])),
      setValues: (values) => Object.keys(values).forEach(k => { store[k] = `'${values[k]}`; })
    };
    repos.AuditLogs = { log: (...args) => audits.push(args) };
  });

  test('today is tracked for the running period only, with count and amount', () => {
    add('t1', TODAY, 'expense', 'cat_food', 18000, { desc: 'Kopi susu' });
    add('t2', TODAY, 'expense', 'cat_food', 25000, { desc: 'Latte', time: '15:00:00' });
    add('t3', TODAY, 'expense', 'cat_food', 40000, { desc: 'Makan siang' });
    add('t4', TODAY, 'expense', 'cat_food', 30000, { desc: 'Kopi batal', status: 'reversed' });
    const s = CoffeeService.stats('2026-11');
    assert.deepEqual(s.today, { date: TODAY, total: 43000, count: 2 });
    assert.equal(s.daily[s.daily.length - 1].count, 2);
    assert.equal(CoffeeService.stats('2026-10').today, null);
  });

  test('no budget by default; invalid stored values read as no budget', () => {
    assert.equal(CoffeeService.stats('2026-11').daily_budget, 0);
    for (const bad of ["'abc", "'-5", "'1.5", "'99999999"]) {
      store.coffee_daily_budget = bad;
      assert.equal(CoffeeService.stats('2026-11').daily_budget, 0, bad);
    }
  });

  test('saving a budget counts the days over it and never changes financial totals', () => {
    add('a', '2026-11-03', 'expense', 'cat_food', 18000, { desc: 'Kopi' });
    add('b', '2026-11-03', 'expense', 'cat_food', 20000, { desc: 'Latte', time: '11:00:00' }); // 38k that day
    add('c', '2026-11-04', 'expense', 'cat_food', 30000, { desc: 'Kopi' }); // exactly at budget
    const before = JSON.stringify(FinancialCalculator.calculateSummary(repos.Transactions.list({})));
    assert.deepEqual(saveCoffeeSettings(token, { daily_budget: 30000 }), { daily_budget: 30000 });
    const s = CoffeeService.stats('2026-11');
    assert.equal(s.daily_budget, 30000);
    assert.equal(s.over_budget_days, 1);
    assert.equal(JSON.stringify(FinancialCalculator.calculateSummary(repos.Transactions.list({}))), before);
    assert.equal(store.coffee_daily_budget, "'30000");
    assert.deepEqual(audits[0].slice(0, 3), ['settings', 'coffee', 'update']);
    assert.deepEqual(audits[0].slice(5, 7), [{ daily_budget: 0 }, { daily_budget: 30000 }]);
    // Digit strings from the form are accepted; it can be switched off again.
    saveCoffeeSettings(token, { daily_budget: '25000' });
    assert.equal(CoffeeService.stats('2026-11').daily_budget, 25000);
    saveCoffeeSettings(token, { daily_budget: 0 });
    const off = CoffeeService.stats('2026-11');
    assert.equal(off.daily_budget, 0);
    assert.equal(off.over_budget_days, 0);
  });

  test('rejects invalid budgets and calls without a session', () => {
    assert.throws(() => saveCoffeeSettings('nope', { daily_budget: 30000 }), /UNAUTHORIZED/);
    for (const bad of [-1, 1.5, 'abc', '', null, undefined, 10000001, '30.000', NaN]) {
      assert.throws(() => saveCoffeeSettings(token, { daily_budget: bad }), /INVALID_SETTINGS/, String(bad));
    }
    assert.throws(() => saveCoffeeSettings(token, null), /INVALID_SETTINGS/);
    assert.equal(CoffeeService.stats('2026-11').daily_budget, 0);
  });

  test('/numi kopi shows today against the budget', () => {
    add('a', TODAY, 'expense', 'cat_food', 45000, { desc: 'Kopi' });
    saveCoffeeSettings(token, { daily_budget: 30000 });
    const out = CoffeeService.text('2026-11');
    assert.match(out, /Hari ini: Rp ?45\.000 dari budget Rp ?30\.000 👀 · 1x/);
    assert.match(out, /Lewat budget harian: 1 hari/);
  });
});

describe('/numi kopi', () => {
  const run = (text) => SlashCommandService.handle({ text });

  test('shows total, comparison, places and the biggest purchase', () => {
    add('a', '2026-11-05', 'expense', 'cat_food', 30000, { desc: 'Kopi susu', merchant: 'Fore' });
    add('p', '2026-10-05', 'expense', 'cat_food', 20000, { desc: 'Kopi' });
    const out = run('kopi');
    assert.match(out, /Kopi — November 2026/);
    assert.match(out, /Rp30\.000/);
    assert.match(out, /▲50%/);
    assert.match(out, /1 transaksi/);
    assert.match(out, /Fore — 1x/);
    assert.match(out, /Terbesar: 05\/11 Kopi susu/);
  });

  test('"kopi lalu" reports the previous period; aliases work', () => {
    add('p', '2026-10-05', 'expense', 'cat_food', 20000, { desc: 'Kopi' });
    assert.match(run('kopi lalu'), /Oktober 2026[\s\S]*Rp20\.000/);
    assert.match(run('coffee'), /Kopi — November 2026/);
    assert.match(run('ngopi'), /Kopi — November 2026/);
  });

  test('empty period gets one friendly line without blaming', () => {
    const out = run('kopi');
    assert.match(out, /Belum ada pengeluaran kopi di periode ini/);
    assert.doesNotMatch(out, /boros|gagal/i);
  });

  test('is listed in help', () => {
    assert.match(slashHelp('/numi'), /\/numi kopi/);
  });
});

describe('flat Apps Script global scope', () => {
  test('CoffeeService resolves its dependencies without require()', () => {
    const ctx = vm.createContext({});
    const load = (file) => vm.runInContext(fs.readFileSync(path.join(__dirname, '../src', file), 'utf8'), ctx);
    ['Utils.js', 'FinancialCalculator.js', 'ReportService.js', 'DashboardAuth.js', 'CoffeeService.js'].forEach(load);
    vm.runInContext(`
      Repositories = { Transactions: { list: () => [{ transaction_id: 't1', date: '2026-11-05', type: 'expense', amount: 18000, status: 'confirmed', description: 'Kopi', merchant_name: '', category_id: 'c' }] }, Categories: { listAll: () => [{ category_id: 'c', category_name: 'Makan' }] }, Settings: { getMap: () => ({}) } };
      ReportService.deps = { repos: Repositories, calc: FinancialCalculator, utils: Utils, today: () => '2026-11-28' };
    `, ctx);
    const stats = vm.runInContext("CoffeeService.stats('2026-11')", ctx);
    assert.equal(stats.total, 18000);
    assert.equal(stats.month_label, 'November 2026');
    assert.equal(vm.runInContext("typeof getCoffeeStats", ctx), 'function');
  });
});
