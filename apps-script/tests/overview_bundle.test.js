/** Ringkasan in one call: Coffee Corner and card bills travel with the overview. */
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const Repos = require('../src/Repositories.js');
const Utils = require('../src/Utils.js');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const DashboardService = require('../src/DashboardService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const { ReportService, formatReportMonth } = require('../src/ReportService.js');
const { CoffeeService, getCoffeeStats } = require('../src/CoffeeService.js');
const { CreditCardService, getCreditCardBills } = require('../src/CreditCardService.js');

const TODAY = '2026-11-28';
let reads, token, sheets;

function sheet(name, headers, rows) {
  return { getDataRange: () => ({ getValues: () => { reads[name] = (reads[name] || 0) + 1; return [headers, ...rows].map(r => r.slice()); } }) };
}

beforeEach(() => {
  reads = {};
  sheets = {
    Transactions: sheet('Transactions', ['transaction_id', 'date', 'type', 'category_id', 'amount', 'account_id', 'to_account_id', 'description', 'status'], [
      ['t1', '2026-10-10', 'expense', 'cat_food', 20000, 'acc_cc', '', 'Kopi susu', 'confirmed'],
      ['t2', '2026-11-28', 'expense', 'cat_food', 25000, 'acc_cc', '', 'Kopi susu', 'confirmed'],
      ['t3', '2026-11-28', 'expense', 'cat_food', 90000, 'acc_cc', '', 'Kopi beans', 'reversed'],
      ['t4', '2026-11-10', 'transfer', '', 15000, 'acc_bca', 'acc_cc', 'Bayar kartu', 'confirmed'],
      ['t5', '2026-11-30', 'expense', 'cat_food', 70000, 'acc_cc', '', 'Kopi besok', 'confirmed']
    ]),
    Accounts: sheet('Accounts', ['account_id', 'account_name', 'account_type', 'is_active', 'statement_day', 'due_day', 'opening_balance'], [
      ['acc_bca', 'BCA', 'bank', true, '', '', ''], ['acc_cc', 'Kartu', 'credit_card', true, 4, 1, 0], ['acc_old', 'Lama', 'credit_card', false, 4, 1, 0]
    ]),
    Categories: sheet('Categories', ['category_id', 'category_name', 'category_type', 'is_active'], [['cat_food', 'Makan', 'expense', true]]),
    Budgets: sheet('Budgets', ['budget_id', 'month', 'category_id', 'planned_amount'], []),
    Settings: sheet('Settings', ['setting_key', 'setting_value'], [['coffee_daily_budget', '30000']])
  };
  const adapter = { sheetAdapter: { getSheetByName: (n) => sheets[n] } };
  const repos = {
    Transactions: new Repos.TransactionRepository(adapter), Accounts: new Repos.AccountRepository(adapter),
    Categories: new Repos.CategoryRepository(adapter), Budgets: new Repos.BudgetRepository(adapter), Settings: new Repos.SettingsRepository(adapter)
  };
  let secret = null;
  DashboardAuth.deps = {
    config: { get: (n) => (n === 'DASHBOARD_PIN' ? '480913' : null) }, auth: AuthSecurity, cache: null,
    getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'e'.repeat(64)
  };
  token = DashboardAuth.login('480913').token;
  ReportService.deps = { repos, calc: FinancialCalculator, utils: Utils, cache: null, dataVersion: () => '1', today: () => TODAY };
  const shared = { repos, calc: FinancialCalculator, utils: Utils, reports: ReportService, formatMonth: formatReportMonth, verify: (t) => DashboardAuth.verify(t) };
  CoffeeService.deps = shared;
  CreditCardService.deps = shared;
  DashboardService.setRepositories(repos);
  DashboardService.OverviewCache.cache = null;
});
afterEach(() => {
  DashboardAuth.deps = ReportService.deps = CoffeeService.deps = CreditCardService.deps = null;
  DashboardService.setRepositories(null);
  DashboardService.OverviewCache.cache = undefined;
});

describe('getOverview with coffee and card bills', () => {
  test('January statement spans two payday periods and accounts for early payments', () => {
    ReportService.deps.today = () => '2027-01-01';
    sheets.Settings = sheet('Settings', ['setting_key', 'setting_value'], [['period_mode', 'payday'], ['payday_day', 26]]);
    const rows = [
      ['2026-11-20', 'expense', 500000, 'acc_cc', '', 'confirmed'],
      ['2026-12-05', 'expense', 300000, 'acc_cc', '', 'confirmed'],
      ['2026-12-27', 'expense', 150000, 'acc_cc', '', 'confirmed'],
      ['2027-01-01', 'expense', 50000, 'acc_cc', '', 'confirmed']
    ];
    sheets.Transactions = sheet('Transactions', ['date', 'type', 'amount', 'account_id', 'to_account_id', 'status'], rows);
    const overview = month => DashboardService.getOverview(token, { month, fresh: true });
    const december = overview('2026-12');
    const january = overview('2027-01');
    assert.equal(january.period.from, '2026-12-26');
    assert.equal(january.summary.summary.total_expense, 200000);
    assert.deepEqual(december.card_bills, january.card_bills);
    const bill = january.card_bills.cards[0];
    assert.equal(bill.last_statement_date, '2026-12-04');
    assert.equal(bill.next_statement_date, '2027-01-04');
    assert.equal(bill.remaining_statement, 500000);
    assert.equal(bill.running_amount, 500000);
    rows.push(['2026-12-10', 'transfer', 500000, 'acc_bca', 'acc_cc', 'confirmed']);
    const paid = overview('2027-01').card_bills.cards[0];
    assert.equal(paid.remaining_statement, 0);
    assert.equal(paid.running_amount, 500000);
    rows.push(['2027-01-01', 'transfer', 500000, 'acc_bca', 'acc_cc', 'confirmed']);
    const prepaid = overview('2027-01').card_bills.cards[0];
    assert.equal(prepaid.cycle_charges, 500000);
    assert.equal(prepaid.paid_early, 500000);
    assert.equal(prepaid.running_amount, 0);
    rows[4][0] = '2026-12-04';
    const noPrintedBalance = overview('2027-01').card_bills.cards[0];
    assert.equal(noPrintedBalance.statement_amount, 0);
    assert.equal(noPrintedBalance.status, 'paid');
    assert.equal(noPrintedBalance.cycle_charges, 500000);
    assert.equal(noPrintedBalance.running_amount, 0);
  });

  test('same numbers as the separate calls, for the running, a past and a future month', () => {
    ['2026-11', '2026-10', '2026-12'].forEach(month => {
      const o = DashboardService.getOverview(token, { month });
      assert.deepEqual(o.coffee, getCoffeeStats(token, { month }), month);
      assert.deepEqual(o.card_bills, getCreditCardBills(token), month);
    });
    const o = DashboardService.getOverview(token, {});
    assert.equal(o.coffee.total, 25000, 'reversed and future-dated coffee excluded');
    assert.equal(o.coffee.daily_budget, 30000);
    assert.equal(o.card_bills.cards.length, 1, 'inactive card excluded');
    assert.equal(o.card_bills.totals.total_outstanding, 30000);
    assert.equal(o.summary.summary.total_expense, 95000, 'overview totals untouched');
  });

  test('reads Transactions, Accounts and Categories once', () => {
    DashboardService.getOverview(token, {});
    assert.deepEqual([reads.Transactions, reads.Accounts, reads.Categories], [1, 1, 1]);
  });

  test('a card that fails is null and the rest of the page still loads; no session, no data', () => {
    const stats = CoffeeService.stats;
    CoffeeService.stats = () => { throw new Error('boom'); };
    try {
      const o = DashboardService.getOverview(token, {});
      assert.equal(o.coffee, null);
      assert.equal(o.card_bills.has_cards, true);
      assert.equal(o.summary.summary.total_expense, 95000);
    } finally {
      CoffeeService.stats = stats;
    }
    assert.throws(() => DashboardService.getOverview('bad', {}), /UNAUTHORIZED/);
  });
});
