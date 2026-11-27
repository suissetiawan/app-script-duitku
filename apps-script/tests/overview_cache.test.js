const { test, describe, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const DashboardService = require('../src/DashboardService.js');
const { DashboardAuth } = require('../src/DashboardAuth.js');
const AuthSecurity = require('../src/AuthSecurity.js');
const { DataVersion, BaseRepository } = require('../src/Repositories.js');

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

/** Minimal CacheService script-cache fake (string values only, like the real one). */
function fakeCache() {
  const data = new Map();
  return {
    data,
    get: (k) => (data.has(k) ? data.get(k) : null),
    getAll: (keys) => Object.fromEntries(keys.filter(k => data.has(k)).map(k => [k, data.get(k)])),
    put: (k, v) => { assert.equal(typeof v, 'string'); assert.ok(v.length <= 100 * 1024, 'value over 100 KB'); data.set(k, v); },
    putAll: (entries) => Object.entries(entries).forEach(([k, v]) => { assert.ok(v.length <= 100 * 1024); data.set(k, v); }),
    remove: (k) => data.delete(k)
  };
}

function buildRepos(transactions) {
  const reads = { transactions: 0 };
  return {
    reads,
    Transactions: {
      list(filters = {}) {
        reads.transactions++;
        return transactions.filter(t => (!filters.from_date || t.date >= filters.from_date) && (!filters.to_date || t.date <= filters.to_date));
      }
    },
    Categories: { listAll: () => [{ category_id: 'cat_food', category_name: 'Makan' }, { category_id: 'cat_salary', category_name: 'Gaji' }] },
    Accounts: { listAll: () => [{ account_id: 'acc_bca', account_name: 'BCA' }, { account_id: 'acc_bri', account_name: 'BRI' }] },
    Budgets: { listByMonth: (m) => (m === '2026-11' ? [{ budget_id: 'b1', month: '2026-11', category_id: 'cat_food', planned_amount: 500000 }] : []) }
  };
}

const TXNS = [
  { transaction_id: 't1', date: '2026-11-20', type: 'expense', amount: 35000, category_id: 'cat_food', account_id: 'acc_bca', status: 'confirmed', _rowNumber: 2 },
  { transaction_id: 't2', date: '2026-11-21', type: 'expense', amount: 50000, category_id: 'cat_food', account_id: 'acc_bca', status: 'reversed', _rowNumber: 3 },
  { transaction_id: 't3', date: '2026-11-22', type: 'income', amount: 10000000, category_id: 'cat_salary', account_id: 'acc_bri', status: 'confirmed', _rowNumber: 4 },
  { transaction_id: 't4', date: '2026-11-23', type: 'transfer', amount: 1000000, account_id: 'acc_bri', to_account_id: 'acc_bca', status: 'confirmed', _rowNumber: 5 },
  { transaction_id: 'old', date: '2026-10-05', type: 'expense', amount: 1, category_id: 'cat_food', account_id: 'acc_bca', status: 'confirmed', _rowNumber: 6 }
];

describe('getOverview', () => {
  let token, repos, cache;

  beforeEach(() => {
    useAuthDeps();
    token = DashboardAuth.login(PIN).token;
    repos = buildRepos(TXNS);
    DashboardService.setRepositories(repos);
    cache = fakeCache();
    DashboardService.OverviewCache.cache = cache;
  });

  afterEach(() => {
    DashboardAuth.deps = null;
    DashboardService.setRepositories(null);
    DashboardService.OverviewCache.cache = undefined;
    delete global.CacheService;
  });

  test('returns the month summary and all transaction types in one call', () => {
    const res = DashboardService.getOverview(token, { month: '2026-11' });
    assert.equal(res.month, '2026-11');
    assert.equal(res.cached, false);
    // Same finance rules as getDashboardSummary: reversed excluded, transfer not income/expense.
    assert.equal(res.summary.summary.total_expense, 35000);
    assert.equal(res.summary.summary.total_income, 10000000);
    assert.deepEqual(res.summary.summary, DashboardService.getDashboardSummary(token, { month: '2026-11' }).summary);
    assert.equal(res.summary.budget_progress[0].actual_spending, 35000);
    // All types, current month only, newest first, with display names and no row numbers.
    assert.deepEqual(res.transactions.items.map(t => t.transaction_id), ['t4', 't3', 't2', 't1']);
    assert.equal(res.transactions.items[0].to_account_name, 'BCA');
    assert.equal(res.transactions.items[3].category_name, 'Makan');
    assert.ok(res.transactions.items.every(t => !('_rowNumber' in t)));
    assert.equal(res.transactions.truncated, false);
    assert.equal(repos.reads.transactions, 2, 'one read for overview + one for the explicit getDashboardSummary comparison');
  });

  test('serves the second request from the server cache without reading Sheets', () => {
    DashboardService.getOverview(token, { month: '2026-11' });
    const before = repos.reads.transactions;
    const again = DashboardService.getOverview(token, { month: '2026-11' });
    assert.equal(again.cached, true);
    assert.equal(repos.reads.transactions, before);
    assert.equal(again.transactions.items.length, 4);
  });

  test('fresh: true bypasses the cache', () => {
    DashboardService.getOverview(token, { month: '2026-11' });
    const before = repos.reads.transactions;
    const res = DashboardService.getOverview(token, { month: '2026-11', fresh: true });
    assert.equal(res.cached, false);
    assert.equal(repos.reads.transactions, before + 1);
  });

  test('a repository write bumps the data version, so the next request misses the cache', () => {
    global.CacheService = { getScriptCache: () => cache };
    DashboardService.getOverview(token, { month: '2026-11' });
    DataVersion.bump();
    const before = repos.reads.transactions;
    const res = DashboardService.getOverview(token, { month: '2026-11' });
    assert.equal(res.cached, false);
    assert.equal(repos.reads.transactions, before + 1);
  });

  test('BaseRepository appendRow and updateRow bump the data version', () => {
    global.CacheService = { getScriptCache: () => cache };
    const sheet = {
      getDataRange: () => ({ getValues: () => [['id', 'name']] }),
      appendRow: () => {},
      getRange: () => ({ getValues: () => [['x', 'y']], setValues: () => {} })
    };
    const repo = new BaseRepository('X', { sheetAdapter: { getSheetByName: () => sheet } });
    const v0 = DataVersion.get();
    repo.appendRow({ id: '1', name: 'a' });
    const v1 = DataVersion.get();
    assert.notEqual(v1, v0);
    repo.updateRow(2, { name: 'b' });
    assert.notEqual(DataVersion.get(), v1);
  });

  test('large payloads are split under the 100 KB CacheService limit and read back intact', () => {
    const many = Array.from({ length: 600 }, (_, i) => ({
      transaction_id: `t${i}`, date: '2026-11-15', type: 'expense', amount: 1000 + i, category_id: 'cat_food',
      account_id: 'acc_bca', status: 'confirmed', description: 'x'.repeat(200), created_at: `2026-11-15T00:00:${String(i % 60).padStart(2, '0')}Z`
    }));
    DashboardService.setRepositories(buildRepos(many));
    const first = DashboardService.getOverview(token, { month: '2026-11' });
    assert.ok([...cache.data.keys()].filter(k => /:\d+$/.test(k)).length > 1, 'expected several chunks');
    const second = DashboardService.getOverview(token, { month: '2026-11' });
    assert.equal(second.cached, true);
    assert.deepEqual(second.transactions, JSON.parse(JSON.stringify(first.transactions)));
  });

  test('a missing chunk is treated as a cache miss', () => {
    DashboardService.getOverview(token, { month: '2026-11' });
    const chunk = [...cache.data.keys()].find(k => k.endsWith(':0'));
    cache.data.delete(chunk);
    assert.equal(DashboardService.getOverview(token, { month: '2026-11' }).cached, false);
  });

  test('rejects calls without a valid session and never touches the cache', () => {
    assert.throws(() => DashboardService.getOverview('bad', { month: '2026-11' }), /UNAUTHORIZED/);
    assert.equal(cache.data.size, 0);
    assert.equal(repos.reads.transactions, 0);
  });

  test('invalid month input falls back to the current month instead of reaching the cache key raw', () => {
    const res = DashboardService.getOverview(token, { month: '2026-11:evil' });
    assert.match(res.month, /^\d{4}-\d{2}$/);
  });
});
