/**
 * Budget ↔ category ↔ account: allocation per account, usage per category and
 * budget pace, shared by the dashboard and /numi rekening.
 */
const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const Utils = require('../src/Utils.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const DashboardService = require('../src/DashboardService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const { ReportService } = require('../src/ReportService.js');
const { SlashCommandService } = require('../src/SlashCommandService.js');

const TODAY = '2026-11-15'; // 50% of the period
const cat = (id, name, home) => ({ category_id: id, category_name: name, category_type: 'expense', is_active: true, budget_account_id: home });
const txn = (id, type, amount, category, account, extra = {}) =>
  Object.assign({ transaction_id: id, date: '2026-11-10', type, amount, category_id: category, account_id: account, status: 'confirmed', description: id, created_at: '2026-11-10T10:00:00Z' }, extra);

const ACCOUNTS = [
  { account_id: 'acc_blu', account_name: 'Kartu Blu', is_active: true },
  { account_id: 'acc_bca', account_name: 'BCA', is_active: true },
  { account_id: 'acc_jago', account_name: 'Jago', is_active: true }
];
const CATEGORIES = [
  cat('cat_food', 'Makan', 'acc_blu'),
  cat('cat_fun', 'Hiburan', 'acc_blu'),
  cat('cat_transport', 'Transport', 'acc_bca'),
  cat('cat_health', 'Kesehatan', 'acc_jago'),
  cat('cat_gift', 'Hadiah', '')
];
const BUDGETS = [
  { category_id: 'cat_food', planned_amount: 1000000 },
  { category_id: 'cat_fun', planned_amount: 200000 },
  { category_id: 'cat_transport', planned_amount: 300000 },
  { category_id: 'cat_health', planned_amount: 400000 },
  { category_id: 'cat_gift', planned_amount: 100000 }
];
const TXNS = [
  txn('a', 'expense', 300000, 'cat_food', 'acc_blu'),
  txn('b', 'expense', 100000, 'cat_food', 'acc_bca'),
  txn('c', 'expense', 150000, 'cat_fun', 'acc_blu'),
  txn('d', 'expense', 350000, 'cat_transport', 'acc_blu'),
  txn('e', 'transfer', 900000, '', 'acc_bca', { to_account_id: 'acc_blu' }), // card repayment
  txn('f', 'expense', 999000, 'cat_food', 'acc_blu', { status: 'reversed' }),
  txn('g', 'income', 5000000, 'cat_salary', 'acc_bca')
];
const compute = (over = {}) => FinancialCalculator.accountBudgets(Object.assign(
  { transactions: TXNS, categories: CATEGORIES, accounts: ACCOUNTS, budgets: BUDGETS, elapsed_pct: 50 }, over));
const byId = (r) => Object.fromEntries(r.accounts.map(a => [a.account_id, a]));

describe('FinancialCalculator.accountBudgets', () => {
  test('allocated budgets are measured against spending from all accounts', () => {
    const blu = byId(compute()).acc_blu;
    assert.equal(blu.amount, 800000);
    assert.deepEqual([blu.planned, blu.used, blu.remaining, blu.used_pct], [1200000, 550000, 650000, 46]);
    assert.deepEqual(blu.allocated.map(c => [c.category_id, c.spent_here, c.spent_elsewhere, c.spent_total, c.used_pct, c.status]), [
      ['cat_fun', 150000, 0, 150000, 75, 'watch'],
      ['cat_food', 300000, 100000, 400000, 40, 'on_track']
    ]);
    assert.equal(blu.status, 'watch', 'a healthy total does not hide a category that runs fast');
  });

  test('spending outside the allocation keeps its own budget status and home account', () => {
    const { acc_blu: blu, acc_bca: bca } = byId(compute());
    assert.deepEqual(blu.outside.map(c => [c.category_id, c.spent_here, c.status, c.budget_account_name]), [['cat_transport', 350000, 'over', 'BCA']]);
    assert.deepEqual([bca.used, bca.remaining, bca.status], [350000, -50000, 'over']);
  });

  test('transfers, income and reversals never count, and the accounts add up to total expense once', () => {
    const r = compute();
    const total = FinancialCalculator.calculateSummary(TXNS).total_expense;
    assert.equal(r.accounts.reduce((s, a) => s + a.amount, 0), total);
    const spent = r.accounts.flatMap(a => a.allocated.concat(a.outside)).reduce((s, c) => s + c.spent_here, 0);
    assert.equal(spent, total);
  });

  test('an account with a budget but no spending is listed; budgets without an account are reported', () => {
    const r = compute();
    const jago = byId(r).acc_jago;
    assert.deepEqual([jago.amount, jago.planned, jago.status], [0, 400000, 'on_track']);
    assert.deepEqual(r.unallocated, [{ category_id: 'cat_gift', category_name: 'Hadiah', planned: 100000 }]);
  });

  test('older sheets without the column, unknown accounts, missing category/account and empty data', () => {
    const plain = CATEGORIES.map(({ budget_account_id, ...c }) => c);
    const r = compute({ categories: plain });
    assert.ok(r.accounts.every(a => a.status === 'no_budget' && a.allocated.length === 0));
    assert.equal(r.unallocated.length, BUDGETS.length);
    assert.equal(compute({ categories: [cat('cat_food', 'Makan', 'acc_gone')] }).accounts.some(a => a.account_id === 'acc_gone'), false);
    const orphan = compute({ transactions: [txn('x', 'expense', 1000, '', '')] }).accounts.find(a => a.account_id === 'unknown');
    assert.deepEqual([orphan.account_name, orphan.outside[0].category_name], ['Tanpa rekening', 'Tanpa kategori']);
    assert.deepEqual(FinancialCalculator.accountBudgets({ elapsed_pct: 100 }), { elapsed_pct: 100, accounts: [], unallocated: [] });
  });

  test('status boundaries: exactly on budget is not over, 10 points ahead is still on track', () => {
    const s = FinancialCalculator.budgetStatus;
    assert.equal(s(100, 100, 100), 'on_track');
    assert.equal(s(100, 101, 100), 'over');
    assert.equal(s(100, 60, 50), 'on_track');
    assert.equal(s(100, 61, 50), 'watch');
    assert.equal(s(0, 500, 50), 'no_budget');
  });
});

describe('dashboard and /numi rekening share the calculation', () => {
  let repos, token, aiFacts;
  beforeEach(() => {
    let secret = null;
    DashboardAuth.deps = {
      config: { get: (n) => (n === 'DASHBOARD_PIN' ? '480913' : null) }, auth: AuthSecurity, cache: null,
      getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'f'.repeat(64)
    };
    token = DashboardAuth.login('480913').token;
    repos = {
      Transactions: { list: (f = {}) => TXNS.filter(t => (!f.status || t.status === f.status) && (!f.from_date || t.date >= f.from_date) && (!f.to_date || t.date <= f.to_date)) },
      Categories: { listAll: () => CATEGORIES },
      Accounts: { listAll: () => ACCOUNTS },
      Budgets: { listByMonth: (m) => (m === '2026-11' ? BUDGETS : []) }
    };
    aiFacts = null;
    DashboardService.setRepositories(repos);
    DashboardService.OverviewCache.cache = null;
    ReportService.deps = {
      repos, calc: FinancialCalculator, utils: Utils, today: () => TODAY,
      gemini: () => ({ generateReview: (f) => { aiFacts = f; return { summary: 'ok', highlights: [], suggestions: [] }; } })
    };
    SlashCommandService.deps = { repos, reports: ReportService, utils: Utils };
  });
  afterEach(() => {
    DashboardAuth.deps = null;
    DashboardService.setRepositories(null);
    DashboardService.OverviewCache.cache = undefined;
    ReportService.deps = null;
    SlashCommandService.deps = null;
  });

  test('overview carries account_budgets with the period pace and needs a session', () => {
    const ov = DashboardService.getOverview(token, { month: '2026-11' });
    assert.deepEqual(ov.summary.account_budgets, compute());
    assert.deepEqual(ReportService.monthlyFacts('2026-11').account_budgets, compute());
    assert.throws(() => DashboardService.getOverview('nope', { month: '2026-11' }), /UNAUTHORIZED/);
  });

  test('/numi rekening shows budget status per account and what is not allocated yet', () => {
    const text = SlashCommandService.handle({ text: 'rekening' });
    assert.match(text, /Kartu Blu — \*Rp800\.000\* \(89%\)\n {3}Anggaran 46% · 👀 perlu dijaga · sisa Rp650\.000/);
    assert.match(text, /BCA — .*\n {3}Anggaran 117% · 👀 lewat Rp50\.000/);
    assert.match(text, /Anggaran tanpa rekening: Hadiah/);
  });

  test('/numi rekening <nama> lists allocated categories, then the rest', () => {
    const text = SlashCommandService.handle({ text: 'rekening blu' });
    assert.match(text, /\*Alokasi anggaran\*: Rp550\.000 \/ Rp1\.200\.000/);
    assert.match(text, /• Makan: Rp400\.000 · 40% · on track · sisa Rp600\.000 · Rp100\.000 dari rekening lain/);
    assert.match(text, /\*Di luar alokasi\*\n• Transport: Rp350\.000 · anggaran 117% · 👀 lewat Rp50\.000/);
    const idle = SlashCommandService.handle({ text: 'rekening jago' });
    assert.match(idle, /Belum ada transaksi di periode ini\.\n\n\*Alokasi anggaran\*: Rp0 \/ Rp400\.000/);
  });

  test('the AI review never receives account names or allocations', () => {
    ReportService.review('2026-11', { fresh: true });
    assert.ok(aiFacts);
    assert.doesNotMatch(JSON.stringify(aiFacts), /Kartu Blu|BCA|Jago|acc_/);
  });
});
