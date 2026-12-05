/**
 * Numi - Dashboard Web Service
 * Serves HTML Service and handles server calls via google.script.run
 */

function _dashGetTxService() {
  if (typeof TransactionService !== 'undefined') return TransactionService;
  return typeof require !== 'undefined' ? require('./TransactionService.js') : null;
}
function _dashGetRepoMod() {
  if (typeof Repositories !== 'undefined') return Repositories;
  return typeof require !== 'undefined' ? require('./Repositories.js') : null;
}
function _dashGetCalcMod() {
  if (typeof FinancialCalculator !== 'undefined') return FinancialCalculator;
  return typeof require !== 'undefined' ? require('./FinancialCalculator.js') : null;
}
function _dashGetReports() {
  if (typeof ReportService !== 'undefined') return ReportService;
  return require('./ReportService.js').ReportService;
}
function _dashGetUtils() {
  if (typeof Utils !== 'undefined') return Utils;
  return typeof require !== 'undefined' ? require('./Utils.js') : null;
}

let _customRepos = null;

function setRepositories(repos) {
  _customRepos = repos;
}

function _getRepos() {
  if (_customRepos) return _customRepos;
  const repoMod = _dashGetRepoMod();
  return repoMod ? (repoMod.Repositories || repoMod) : null;
}

/**
 * Every data/edit function requires a valid dashboard session token (see DashboardAuth.js).
 * The Web App is public ("Anyone") because the Worker posts chat events to it, so the
 * page itself is only a shell; data never leaves the server without a token.
 */
function _verifyOwnerAuthorization(token) {
  const mod = (typeof DashboardAuth !== 'undefined') ? DashboardAuth : require('./DashboardAuth.js').DashboardAuth;
  return mod.verify(token);
}

/**
 * HTTP GET entrypoint for Apps Script Web App
 */
function doGet(e) {
  // Dashboard.html is a static single-file build of dashboard/ (React + shadcn/ui).
  // It contains no data; everything is fetched through token-checked functions below.
  const env = _dashConfig().appEnv();
  return HtmlService.createHtmlOutputFromFile('Dashboard')
    .setTitle(env === 'staging' ? '[Staging] Numi' : 'Numi')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.DEFAULT);
}

function _dashConfig() {
  return (typeof Config !== 'undefined') ? Config : require('./Config.js').Config;
}

/**
 * Public, non-sensitive info for the login screen (environment label only).
 */
function getAppInfo() {
  return { env: _dashConfig().appEnv() };
}

/**
 * Returns summary KPI data, category breakdown, budget progress, and recent transactions.
 */
function getDashboardSummary(token, filters = {}) {
  _verifyOwnerAuthorization(token);
  return _buildSummary(_getRepos(), filters);
}

/**
 * Summary for one month. `pre` lets getOverview pass rows it already read so each
 * sheet is read once per request.
 */
function _buildSummary(repos, filters = {}, pre = {}) {
  const utils = _dashGetUtils();
  const reports = _dashGetReports();
  const today = pre.today || (reports && reports.today ? reports.today() : (utils ? utils.Dates.todayDate() : '2026-11-28'));
  const periodCfg = pre.periodConfig || (utils && utils.Periods ? utils.Periods.readConfig(repos) : { mode: 'monthly', payday_day: 25 });
  const currentMonth = filters.month || (utils && utils.Periods ? utils.Periods.periodForDate(today, periodCfg) : today.slice(0, 7));
  const range = utils && utils.Periods ? utils.Periods.getRange(currentMonth, periodCfg) : { from: `${currentMonth}-01`, to: `${currentMonth}-31`, days: 30 };
  const fromDate = filters.from_date || range.from;
  const toDate = filters.to_date || range.to;

  // Fetch all transactions in range
  const allTxns = pre.transactions || (repos && repos.Transactions ? repos.Transactions.list({ from_date: fromDate, to_date: toDate }) : []);

  // Summary calculation
  const calcMod = _dashGetCalcMod();
  const summary = calcMod ? calcMod.calculateSummary(allTxns) : { total_income: 0, total_expense: 0, net_cash_flow: 0, savings_rate: 0, expense_by_category: {} };

  // Categories & Accounts Lookup Maps
  const categories = pre.categories || (repos && repos.Categories ? repos.Categories.listAll() : []);
  const accounts = pre.accounts || (repos && repos.Accounts ? repos.Accounts.listAll() : []);
  const catMap = {};
  categories.forEach(c => { catMap[c.category_id] = c.category_name; });
  const accMap = {};
  accounts.forEach(a => { accMap[a.account_id] = a.account_name; });

  // Map category breakdown with human-readable names
  const expenseByCategoryNamed = [];
  if (summary.expense_by_category) {
    Object.entries(summary.expense_by_category).forEach(([catId, amount]) => {
      expenseByCategoryNamed.push({
        category_id: catId,
        category_name: catMap[catId] || catId,
        amount
      });
    });
  }
  expenseByCategoryNamed.sort((a, b) => b.amount - a.amount);

  // Expense per paying account (transfers and reversals excluded by the calculator)
  const expenseByAccountNamed = Object.entries(summary.expense_by_account || {})
    .map(([accId, amount]) => ({
      account_id: accId,
      account_name: accMap[accId] || (accId === 'unknown' ? 'Tanpa rekening' : accId),
      amount,
      share_pct: summary.total_expense > 0 ? Math.round((amount / summary.total_expense) * 100) : 0
    }))
    .sort((a, b) => b.amount - a.amount);

  // Budget Progress
  const budgets = repos && repos.Budgets ? repos.Budgets.listByMonth(currentMonth) : [];
  const budgetProgress = budgets.map(b => {
    const catExpenses = allTxns.filter(t => t.category_id === b.category_id && t.type === 'expense' && t.status === 'confirmed');
    const actual = catExpenses.reduce((sum, t) => sum + Number(t.amount || 0), 0);
    const planned = Number(b.planned_amount || 0);
    const remaining = planned - actual;
    const percentage = planned > 0 ? Math.round((actual / planned) * 100) : 0;
    return {
      budget_id: b.budget_id,
      category_id: b.category_id,
      category_name: catMap[b.category_id] || b.category_id,
      planned_amount: planned,
      actual_spending: actual,
      remaining_amount: remaining,
      percentage_used: percentage,
      is_over_budget: actual > planned
    };
  });

  // Recent transactions (last 10)
  const recent = [...allTxns]
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : (b.created_at || '').localeCompare(a.created_at || '')))
    .slice(0, 10)
    .map(t => Object.assign({}, t, {
      category_name: catMap[t.category_id] || t.category_id,
      account_name: accMap[t.account_id] || t.account_id,
      to_account_name: accMap[t.to_account_id] || t.to_account_id
    }));

  return {
    month: currentMonth,
    from_date: fromDate,
    to_date: toDate,
    period: {
      mode: periodCfg.mode,
      payday_day: periodCfg.payday_day,
      from: fromDate,
      to: toDate,
      days: range.days
    },
    summary,
    expense_by_category: expenseByCategoryNamed,
    expense_by_account: expenseByAccountNamed,
    budget_progress: budgetProgress,
    recent_transactions: recent
  };
}

/**
 * Filtered transaction list with pagination support
 */
function listTransactions(token, filters = {}, pagination = { page: 1, pageSize: 25 }) {
  _verifyOwnerAuthorization(token);
  const repos = _getRepos();
  const categories = repos && repos.Categories ? repos.Categories.listAll() : [];
  const accounts = repos && repos.Accounts ? repos.Accounts.listAll() : [];
  const catMap = {};
  categories.forEach(c => { catMap[c.category_id] = c.category_name; });
  const accMap = {};
  accounts.forEach(a => { accMap[a.account_id] = a.account_name; });

  let items = repos && repos.Transactions ? repos.Transactions.list(filters) : [];

  // Sort descending by date, then created_at
  items.sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : (b.created_at || '').localeCompare(a.created_at || '')));

  const totalCount = items.length;
  const page = Math.max(1, pagination.page || 1);
  const pageSize = Math.max(5, pagination.pageSize || 25);
  const startIndex = (page - 1) * pageSize;
  const pagedItems = items.slice(startIndex, startIndex + pageSize).map(t => Object.assign({}, t, {
    category_name: catMap[t.category_id] || t.category_id,
    account_name: accMap[t.account_id] || t.account_id,
    to_account_name: accMap[t.to_account_id] || t.to_account_id
  }));

  return {
    items: pagedItems,
    total: totalCount,
    page,
    pageSize,
    totalPages: Math.ceil(totalCount / pageSize)
  };
}

const OVERVIEW_CACHE_TTL_SECONDS = 5 * 60; // also bounds staleness after manual edits in Sheets
const OVERVIEW_CACHE_CHUNK = 30 * 1024;     // chars; CacheService caps values at 100 KB and UTF-8 can use 3 bytes/char
const OVERVIEW_CACHE_MAX_CHUNKS = 60;
const OVERVIEW_MAX_TRANSACTIONS = 1000;

/**
 * Server-side cache for the overview payload. Lives in the script cache (never in
 * the browser), keyed by the data version so any repository write invalidates it.
 */
const OverviewCache = {
  cache: undefined, // tests inject a fake; null disables caching

  _store() {
    if (OverviewCache.cache !== undefined) return OverviewCache.cache;
    return (typeof CacheService !== 'undefined') ? CacheService.getScriptCache() : null;
  },

  get(key) {
    const store = OverviewCache._store();
    if (!store) return null;
    try {
      const n = parseInt(store.get(`${key}:n`) || '0', 10);
      if (!n) return null;
      const keys = Array.from({ length: n }, (_, i) => `${key}:${i}`);
      const parts = store.getAll(keys);
      if (keys.some(k => typeof parts[k] !== 'string')) return null;
      return JSON.parse(keys.map(k => parts[k]).join(''));
    } catch (e) {
      return null; // a corrupt or evicted entry is just a miss
    }
  },

  put(key, value) {
    const store = OverviewCache._store();
    if (!store) return;
    try {
      const json = JSON.stringify(value);
      const n = Math.ceil(json.length / OVERVIEW_CACHE_CHUNK) || 1;
      if (n > OVERVIEW_CACHE_MAX_CHUNKS) return;
      const entries = {};
      for (let i = 0; i < n; i++) entries[`${key}:${i}`] = json.slice(i * OVERVIEW_CACHE_CHUNK, (i + 1) * OVERVIEW_CACHE_CHUNK);
      store.putAll(entries, OVERVIEW_CACHE_TTL_SECONDS);
      store.put(`${key}:n`, String(n), OVERVIEW_CACHE_TTL_SECONDS); // written last: readers only see complete entries
    } catch (e) {
      // caching is best effort
    }
  }
};

function _dataVersion() {
  const mod = _dashGetRepoMod();
  const dv = mod && mod.DataVersion ? mod.DataVersion : (typeof DataVersion !== 'undefined' ? DataVersion : null);
  return dv ? dv.get() : '0';
}

/**
 * One round trip for the overview page: month summary plus that month's
 * transactions (newest first, all types; the browser filters by type).
 * filters: { month: 'YYYY-MM', fresh?: boolean } — fresh skips the cache.
 */
function getOverview(token, filters = {}) {
  _verifyOwnerAuthorization(token);
  const utils = _dashGetUtils();
  const reports = _dashGetReports();
  const repos = _getRepos();
  const today = reports.today();
  const periodCfg = utils && utils.Periods ? utils.Periods.readConfig(repos) : { mode: 'monthly', payday_day: 25 };
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(filters.month || ''))
    ? filters.month
    : (utils && utils.Periods ? utils.Periods.periodForDate(today, periodCfg) : today.slice(0, 7));
  // Today's date & period config are part of the key so midnight rollover and cycle changes never serve stale data.
  const key = `overview:v3:${month}:${periodCfg.mode}:${periodCfg.payday_day}:${today}:${_dataVersion()}`;

  if (!filters.fresh) {
    const hit = OverviewCache.get(key);
    if (hit) return Object.assign(hit, { cached: true });
  }

  const range = utils && utils.Periods ? utils.Periods.getRange(month, periodCfg) : { from: `${month}-01`, to: `${month}-31`, days: 30 };
  const fromDate = range.from;
  const toDate = range.to;
  // One sheet read serves the selected period and today (which may be another period).
  const allRows = repos && repos.Transactions ? repos.Transactions.list({}) : [];
  const transactions = allRows.filter(t => t.date >= fromDate && t.date <= toDate);
  const categories = repos && repos.Categories ? repos.Categories.listAll() : [];
  const accounts = repos && repos.Accounts ? repos.Accounts.listAll() : [];

  const summary = _buildSummary(repos, { month }, { transactions, categories, accounts, periodConfig: periodCfg, today });
  const todaySnapshot = reports.daySnapshot(today, { transactions: allRows, categories, accounts });

  const catMap = {};
  categories.forEach(c => { catMap[c.category_id] = c.category_name; });
  const accMap = {};
  accounts.forEach(a => { accMap[a.account_id] = a.account_name; });
  const sorted = [...transactions]
    .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : (b.created_at || '').localeCompare(a.created_at || '')));
  const items = sorted.slice(0, OVERVIEW_MAX_TRANSACTIONS).map(t => {
    const row = Object.assign({}, t, {
      category_name: catMap[t.category_id] || t.category_id,
      account_name: accMap[t.account_id] || t.account_id,
      to_account_name: accMap[t.to_account_id] || t.to_account_id
    });
    delete row._rowNumber;
    return row;
  });

  const result = {
    month,
    period: {
      mode: periodCfg.mode,
      payday_day: periodCfg.payday_day,
      from: fromDate,
      to: toDate,
      days: range.days
    },
    summary,
    transactions: { items, total: transactions.length, truncated: transactions.length > items.length },
    today: todaySnapshot,
    generated_at: new Date().toISOString()
  };
  OverviewCache.put(key, result);
  return Object.assign({}, result, { cached: false });
}

/**
 * AI review for the dashboard's "Analisis AI" card. Numbers come from ReportService;
 * Gemini only writes the commentary. Cached per month + data version.
 */
function getMonthlyReview(token, filters = {}) {
  _verifyOwnerAuthorization(token);
  const reports = _dashGetReports();
  const today = reports.today();
  const current = reports.currentPeriod ? reports.currentPeriod(today) : today.slice(0, 7);
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(filters.month || '')) ? filters.month : current;
  const cfg = reports.periodConfig ? reports.periodConfig() : { mode: 'monthly', payday_day: 25 };
  const range = reports.periodRange ? reports.periodRange(month) : { from: `${month}-01`, to: `${month}-31` };
  const countedTo = month === current ? today : range.to;
  const shape = (review) => ({
    month,
    period_mode: cfg.mode,
    payday_day: cfg.payday_day,
    period_from: range.from,
    period_to: range.to,
    counted_to: countedTo,
    is_month_to_date: Boolean(review.is_month_to_date),
    days_counted: review.days_counted || null,
    review
  });
  // Opening the card only shows what is saved; Gemini runs on "Buat review" / regenerate.
  if (filters.saved_only) {
    const saved = reports.savedReview(month);
    return saved ? shape(saved) : { month, review: null };
  }
  try {
    return shape(reports.review(month, { fresh: Boolean(filters.fresh), source: 'dashboard' }));
  } catch (err) {
    const msg = String(err && err.message || err);
    console.error(`Dashboard review failed: ${msg.slice(0, 200)}`);
    throw new Error(/429|RESOURCE_EXHAUSTED|quota/i.test(msg)
      ? 'AI_UNAVAILABLE: Kuota Gemini sedang habis. Coba lagi nanti.'
      : 'AI_UNAVAILABLE: Gemini sedang tidak bisa dihubungi. Coba lagi sebentar.');
  }
}

/**
 * "Laporan" page: the same reports as the Slack /numi command, as data.
 * period: 'today' | 'yesterday' | 'week' | 'month' (with filters.month = 'YYYY-MM').
 */
function getReport(token, filters = {}) {
  _verifyOwnerAuthorization(token);
  const reports = _dashGetReports();
  const today = reports.today();
  const shift = (ymd, days) => {
    const [y, m, d] = ymd.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
  };
  switch (filters.period) {
    case 'today':
      return Object.assign({ kind: 'day' }, reports.daySnapshot(today));
    case 'yesterday':
      return Object.assign({ kind: 'day' }, reports.daySnapshot(shift(today, -1)));
    case 'week': {
      const [y, m, d] = today.split('-').map(Number);
      const offset = (new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7; // Monday start
      return Object.assign({ kind: 'period' }, reports.periodSummary(shift(today, -offset), today));
    }
    case 'month': {
      const current = reports.currentPeriod ? reports.currentPeriod(today) : today.slice(0, 7);
      const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(String(filters.month || '')) && filters.month <= current ? filters.month : current;
      return Object.assign({ kind: 'month' }, reports.monthlyFacts(month));
    }
    default:
      throw new Error('INVALID_PERIOD: Periode laporan tidak dikenal.');
  }
}

/**
 * Update transaction from Dashboard
 */
function updateTransaction(token, input) {
  _verifyOwnerAuthorization(token);
  if (!input || !input.transaction_id) {
    throw new Error('Transaction ID is required for update.');
  }
  const txMod = _dashGetTxService();
  const txService = typeof txMod === 'function' ? new txMod() : txMod;
  return txService.updateTransaction(input.transaction_id, input, { type: 'owner', id: 'web_dashboard' });
}

/**
 * Reverse transaction from Dashboard with audit log
 */
function reverseTransaction(token, transactionId, reason = 'Dibatalkan melalui Web Dashboard') {
  _verifyOwnerAuthorization(token);
  if (!transactionId) {
    throw new Error('Transaction ID is required for reversal.');
  }
  const txMod = _dashGetTxService();
  const txService = typeof txMod === 'function' ? new txMod() : txMod;
  return txService.reverseTransaction(transactionId, reason, { type: 'owner', id: 'web_dashboard' });
}

/**
 * List active accounts
 */
function listAccounts(token) {
  _verifyOwnerAuthorization(token);
  const repos = _getRepos();
  return repos && repos.Accounts ? repos.Accounts.listActive() : [];
}

/**
 * List active categories
 */
function listCategories(token) {
  _verifyOwnerAuthorization(token);
  const repos = _getRepos();
  return repos && repos.Categories ? repos.Categories.listActive() : [];
}

/**
 * List budgets by month
 */
function listBudgets(token, month) {
  _verifyOwnerAuthorization(token);
  const repos = _getRepos();
  return repos && repos.Budgets ? repos.Budgets.listByMonth(month) : [];
}

/**
 * Save / update monthly budget
 */
function saveBudget(token, input) {
  _verifyOwnerAuthorization(token);
  if (!input || !input.month || !input.category_id || input.planned_amount === undefined) {
    throw new Error('month, category_id, and planned_amount are required');
  }
  const repos = _getRepos();
  if (!repos || !repos.Budgets) throw new Error('Budgets repository unavailable');
  const amount = Number(input.planned_amount);
  if (!Number.isInteger(amount) || amount < 0) {
    throw new Error('INVALID_SETTINGS: Anggaran harus bilangan bulat rupiah ≥ 0.');
  }
  return repos.Budgets.saveBudget(input.month, input.category_id, amount);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    setRepositories,
    doGet,
    getAppInfo,
    getDashboardSummary,
    getOverview,
    getMonthlyReview,
    getReport,
    OverviewCache,
    listTransactions,
    updateTransaction,
    reverseTransaction,
    listAccounts,
    listCategories,
    listBudgets,
    saveBudget
  };
}
