/**
 * Expense per paying account (dashboard "Per rekening").
 * Same rules as every other aggregate: confirmed expenses only, transfers and
 * reversals excluded, credit-card purchases count against the card.
 */
const { test } = require('node:test');
const assert = require('node:assert/strict');
const FinancialCalculator = require('../src/FinancialCalculator.js');
const DashboardService = require('../src/DashboardService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const { ReportService } = require('../src/ReportService.js');
const Utils = require('../src/Utils.js');

const TXNS = [
  { transaction_id: 'a', date: '2026-11-03', type: 'expense', amount: 50000, category_id: 'cat_food', account_id: 'acc_bca', status: 'confirmed' },
  { transaction_id: 'b', date: '2026-11-04', type: 'expense', amount: 150000, category_id: 'cat_food', account_id: 'acc_cc', status: 'confirmed' },
  { transaction_id: 'c', date: '2026-11-05', type: 'expense', amount: 30000, category_id: 'cat_food', account_id: 'acc_bca', status: 'confirmed' },
  { transaction_id: 'd', date: '2026-11-06', type: 'transfer', amount: 150000, account_id: 'acc_bca', to_account_id: 'acc_cc', status: 'confirmed' }, // card repayment
  { transaction_id: 'e', date: '2026-11-07', type: 'expense', amount: 999000, category_id: 'cat_food', account_id: 'acc_bca', status: 'reversed' },
  { transaction_id: 'f', date: '2026-11-08', type: 'income', amount: 9000000, category_id: 'cat_salary', account_id: 'acc_bca', status: 'confirmed' }
];
const ACCOUNTS = [{ account_id: 'acc_bca', account_name: 'BCA Debit' }, { account_id: 'acc_cc', account_name: 'Kartu Kredit' }];

test('calculator: per-account expense excludes transfers (card repayment), reversals and income', () => {
  const s = FinancialCalculator.calculateSummary(TXNS);
  assert.deepEqual(s.expense_by_account, { acc_bca: 80000, acc_cc: 150000 });
  assert.equal(Object.values(s.expense_by_account).reduce((a, b) => a + b, 0), s.total_expense, 'sums to total expense: no double count');
});

test('dashboard overview and Laporan return named, sorted per-account rows; AI never sees account names', () => {
  let secret = null;
  DashboardAuth.deps = {
    config: { get: (n) => (n === 'DASHBOARD_PIN' ? '480913' : null) }, auth: AuthSecurity, cache: null,
    getSecret: () => secret, setSecret: (v) => { secret = v; }, setPin: () => {}, randomHex: () => 'f'.repeat(64)
  };
  const token = DashboardAuth.login('480913').token;
  const repos = {
    Transactions: { list: (f = {}) => TXNS.filter(t => (!f.from_date || t.date >= f.from_date) && (!f.to_date || t.date <= f.to_date)) },
    Categories: { listAll: () => [{ category_id: 'cat_food', category_name: 'Makan', category_type: 'expense' }] },
    Accounts: { listAll: () => ACCOUNTS },
    Budgets: { listByMonth: () => [] }
  };
  DashboardService.setRepositories(repos);
  DashboardService.OverviewCache.cache = null;
  let aiFacts = null;
  ReportService.deps = {
    repos, calc: FinancialCalculator, utils: Utils, today: () => '2026-11-28',
    gemini: () => ({ generateReview: (f) => { aiFacts = f; return { summary: 'ok', highlights: [], suggestions: [] }; } })
  };
  try {
    const ov = DashboardService.getOverview(token, { month: '2026-11' });
    assert.deepEqual(ov.summary.expense_by_account.map(a => [a.account_name, a.amount, a.share_pct]), [['Kartu Kredit', 150000, 65], ['BCA Debit', 80000, 35]]);

    const month = DashboardService.getReport(token, { period: 'month', month: '2026-11' });
    assert.deepEqual(month.accounts.map(a => a.account_name), ['Kartu Kredit', 'BCA Debit']);
    const week = DashboardService.getReport(token, { period: 'week' });
    assert.ok(Array.isArray(week.accounts));

    ReportService.review('2026-11', { fresh: true });
    assert.doesNotMatch(JSON.stringify(aiFacts), /BCA|Kartu Kredit|acc_/);
  } finally {
    DashboardAuth.deps = null;
    DashboardService.setRepositories(null);
    DashboardService.OverviewCache.cache = undefined;
    ReportService.deps = null;
  }
});
