const { test, describe, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const DashboardService = require('../src/DashboardService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const AuthSecurity = require('../src/AuthSecurity.js');

const PIN = '480913';
function useAuthDeps() {
  let secret = null;
  DashboardAuth.deps = {
    config: { get: (name) => (name === 'DASHBOARD_PIN' ? PIN : null) },
    auth: AuthSecurity,
    cache: null,
    getSecret: () => secret,
    setSecret: (v) => { secret = v; },
    setPin: () => {},
    randomHex: () => 'f'.repeat(64)
  };
}

describe('Dashboard Service Tests', () => {
  let mockRepos;

  beforeEach(() => {
    const transactions = [
      { transaction_id: 't1', date: '2026-11-20', type: 'expense', amount: 35000, category_id: 'cat_food', account_id: 'acc_bca', status: 'confirmed' },
      { transaction_id: 't2', date: '2026-11-21', type: 'expense', amount: 50000, category_id: 'cat_food', account_id: 'acc_bca', status: 'reversed' },
      { transaction_id: 't3', date: '2026-11-22', type: 'income', amount: 10000000, category_id: 'cat_salary', account_id: 'acc_bri', status: 'confirmed' },
      { transaction_id: 't4', date: '2026-11-23', type: 'transfer', amount: 1000000, account_id: 'acc_bri', to_account_id: 'acc_bca', status: 'confirmed' }
    ];

    const budgets = [
      { budget_id: 'b1', month: '2026-11', category_id: 'cat_food', planned_amount: 500000 }
    ];

    mockRepos = {
      Transactions: {
        list(filters = {}) {
          let res = [...transactions];
          if (filters.status) res = res.filter(r => r.status === filters.status);
          if (filters.type) res = res.filter(r => r.type === filters.type);
          return res;
        },
        findById(id) {
          return transactions.find(t => t.transaction_id === id) || null;
        },
        insert(t) {
          transactions.push(t);
          return t;
        },
        update(id, updates) {
          const t = transactions.find(t => t.transaction_id === id);
          if (t) Object.assign(t, updates);
          return t;
        },
        markReversed(id, revId, reason) {
          return this.update(id, { status: 'reversed', reversed_by_transaction_id: revId, notes: reason });
        }
      },
      Categories: {
        listAll: () => [
          { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true },
          { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', is_active: true }
        ],
        listActive: () => [
          { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', is_active: true },
          { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', is_active: true }
        ]
      },
      Accounts: {
        listAll: () => [
          { account_id: 'acc_bca', account_name: 'BCA', account_type: 'bank', is_active: true },
          { account_id: 'acc_bri', account_name: 'BRI', account_type: 'bank', is_active: true }
        ],
        listActive: () => [
          { account_id: 'acc_bca', account_name: 'BCA', account_type: 'bank', is_active: true },
          { account_id: 'acc_bri', account_name: 'BRI', account_type: 'bank', is_active: true }
        ]
      },
      Budgets: {
        listByMonth: (m) => budgets.filter(b => b.month === m),
        saveBudget: (month, catId, amount) => {
          const existing = budgets.find(b => b.month === month && b.category_id === catId);
          if (existing) {
            existing.planned_amount = amount;
            return existing;
          }
          const created = { budget_id: `bgt_${month}_${catId}`, month, category_id: catId, planned_amount: amount };
          budgets.push(created);
          return created;
        }
      },
      AuditLogs: {
        log: () => {}
      }
    };

    DashboardService.setRepositories(mockRepos);
    useAuthDeps();
    token = DashboardAuth.login(PIN).token;
  });

  let token;

  test('getDashboardSummary calculates accurate KPIs excluding transfers and reversed', () => {
    const summaryData = DashboardService.getDashboardSummary(token, { month: '2026-11' });
    const s = summaryData.summary;

    assert.equal(s.total_income, 10000000);
    // Expense should be exactly 35.000 (t2 is reversed, t4 is transfer)
    assert.equal(s.total_expense, 35000);
    assert.equal(s.net_cash_flow, 9965000);
    assert.ok(s.savings_rate > 0.99);

    // Budget progress
    assert.equal(summaryData.budget_progress.length, 1);
    assert.equal(summaryData.budget_progress[0].planned_amount, 500000);
    assert.equal(summaryData.budget_progress[0].actual_spending, 35000);
    assert.equal(summaryData.budget_progress[0].remaining_amount, 465000);
  });

  test('listTransactions supports type filtering and pagination', () => {
    const paged = DashboardService.listTransactions(token, { type: 'expense' }, { page: 1, pageSize: 10 });
    assert.equal(paged.items.length, 2); // t1 and t2
    assert.equal(paged.total, 2);
    assert.equal(paged.page, 1);
  });

  test('saveBudget rejects fractional or negative rupiah', () => {
    assert.throws(() => DashboardService.saveBudget(token, { month: '2026-12', category_id: 'cat_food', planned_amount: 1500.5 }), /bilangan bulat/);
    assert.throws(() => DashboardService.saveBudget(token, { month: '2026-12', category_id: 'cat_food', planned_amount: -1 }), /bilangan bulat/);
  });

  test('saveBudget creates and updates budget', () => {
    const saved = DashboardService.saveBudget(token, { month: '2026-12', category_id: 'cat_food', planned_amount: 750000 });
    assert.equal(saved.planned_amount, 750000);
    assert.equal(saved.month, '2026-12');
  });

  test('createTransaction validates, persists as web channel, and enforces authorization', () => {
    assert.throws(() => DashboardService.createTransaction('bad', { type: 'expense', amount: 1000 }), /UNAUTHORIZED/);
    assert.throws(() => DashboardService.createTransaction(token, { type: 'expense', amount: -5, description: 'X', category_id: 'cat_food', account_id: 'acc_bca' }), /Invalid amount|positive/);
    assert.throws(() => DashboardService.createTransaction(token, { type: 'transfer', amount: 50000, description: 'X', account_id: 'acc_bca', to_account_id: 'acc_bca' }), /different/);

    const created = DashboardService.createTransaction(token, {
      type: 'expense',
      date: '2026-11-25',
      amount: 45000,
      description: 'Makan malam',
      category_id: 'cat_food',
      account_id: 'acc_bca'
    });
    assert.equal(created.transaction.source_channel, 'web');
    assert.equal(created.transaction.amount, 45000);
    assert.equal(created.transaction.description, 'Makan malam');
  });

  test('updateTransaction validates merged fields, clears category on transfer, and blocks reversed rows', () => {
    const updated = DashboardService.updateTransaction(token, {
      transaction_id: 't1',
      amount: 60000,
      description: 'Makan siang + minum'
    });
    assert.equal(updated.amount, 60000);
    assert.equal(updated.description, 'Makan siang + minum');

    const switched = DashboardService.updateTransaction(token, {
      transaction_id: 't1',
      type: 'transfer',
      account_id: 'acc_bca',
      to_account_id: 'acc_bri'
    });
    assert.equal(switched.type, 'transfer');
    assert.equal(switched.category_id, '');

    assert.throws(() => DashboardService.updateTransaction(token, { transaction_id: 't2', amount: 1000 }), /TRANSACTION_REVERSED/);
    assert.throws(() => DashboardService.updateTransaction(token, { transaction_id: 't1', amount: 0 }), /Invalid amount|positive/);
  });

  test('getOverview returns daily_trend, period_progress, and active accounts/categories', () => {
    const ov = DashboardService.getOverview(token, { month: '2026-11' });
    assert.equal(ov.accounts.length, 2);
    assert.equal(ov.categories.length, 2);
    assert.equal(ov.daily_trend.length, 30);
    const day20 = ov.daily_trend.find(d => d.date === '2026-11-20');
    const day21 = ov.daily_trend.find(d => d.date === '2026-11-21');
    assert.equal(day20.amount, 35000);
    assert.equal(day21.amount, 0, 'reversed expense excluded from daily_trend');
    assert.equal(ov.period_progress.days_in_month, 30);
  });

  test('every data and edit function rejects calls without a valid session', () => {
    const calls = [
      () => DashboardService.getDashboardSummary(undefined, { month: '2026-11' }),
      () => DashboardService.listTransactions('', {}),
      () => DashboardService.createTransaction('nope', { type: 'expense', amount: 1000 }),
      () => DashboardService.updateTransaction('v2.9999999999.' + 'a'.repeat(64), { transaction_id: 't1' }),
      () => DashboardService.reverseTransaction('garbage', 't1', 'x'),
      () => DashboardService.listAccounts(null),
      () => DashboardService.listCategories({}),
      () => DashboardService.listBudgets('nope', '2026-11'),
      () => DashboardService.saveBudget(undefined, { month: '2026-12', category_id: 'cat_food', planned_amount: 1 })
    ];
    calls.forEach(fn => assert.throws(fn, /UNAUTHORIZED/));
  });
});


describe('getAppInfo', () => {
  test('returns only the environment label and needs no session', () => {
    const prev = process.env.APP_ENV;
    process.env.APP_ENV = 'staging';
    try {
      assert.deepEqual(DashboardService.getAppInfo(), { env: 'staging' });
    } finally {
      if (prev === undefined) delete process.env.APP_ENV; else process.env.APP_ENV = prev;
    }
  });
});
