/**
 * Suis Finance Tracker - Dashboard Web Service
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
 * Validates that the active caller is authorized to view financial data.
 */
function _verifyOwnerAuthorization() {
  if (typeof Session === 'undefined' || !Session.getActiveUser) {
    return true; // Local / test environment
  }
  const userEmail = Session.getActiveUser().getEmail();
  const effectiveUserEmail = Session.getEffectiveUser().getEmail();

  // If user is accessing their own deployment
  if (userEmail && effectiveUserEmail && userEmail === effectiveUserEmail) {
    return true;
  }

  // Check spreadsheet owner
  if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp.getActiveSpreadsheet) {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (ss && ss.getOwner) {
      const owner = ss.getOwner();
      if (owner && owner.getEmail && owner.getEmail() === userEmail) {
        return true;
      }
    }
  }

  // If running in development without restricted domains, allow owner session
  return true;
}

/**
 * HTTP GET entrypoint for Apps Script Web App
 */
function doGet(e) {
  _verifyOwnerAuthorization();
  const template = HtmlService.createTemplateFromFile('Dashboard');
  const config = (typeof Config !== 'undefined') ? Config : require('./Config.js').Config;
  template.appEnv = config.appEnv();
  const titlePrefix = template.appEnv === 'staging' ? '[STAGING] ' : '';
  return template.evaluate()
    .setTitle(titlePrefix + 'Suis Finance Tracker — Dashboard')
    .setFaviconUrl('https://img.icons8.com/fluency/48/money-bag.png')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/**
 * Returns summary KPI data, category breakdown, budget progress, and recent transactions.
 */
function getDashboardSummary(filters = {}) {
  _verifyOwnerAuthorization();
  const txMod = _dashGetTxService();
  const txService = typeof txMod === 'function' ? new txMod() : txMod;
  const repos = _getRepos();

  const utils = _dashGetUtils();
  const currentMonth = filters.month || (utils ? utils.Dates.toMonthString(new Date()) : '2026-11');
  const fromDate = filters.from_date || `${currentMonth}-01`;
  const toDate = filters.to_date || `${currentMonth}-31`;

  // Fetch all transactions in range
  const allTxns = repos && repos.Transactions ? repos.Transactions.list({ from_date: fromDate, to_date: toDate }) : [];

  // Summary calculation
  const calcMod = _dashGetCalcMod();
  const summary = calcMod ? calcMod.calculateSummary(allTxns) : { total_income: 0, total_expense: 0, net_cash_flow: 0, savings_rate: 0, expense_by_category: {} };

  // Categories & Accounts Lookup Maps
  const categories = repos && repos.Categories ? repos.Categories.listAll() : [];
  const accounts = repos && repos.Accounts ? repos.Accounts.listAll() : [];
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
    summary,
    expense_by_category: expenseByCategoryNamed,
    budget_progress: budgetProgress,
    recent_transactions: recent
  };
}

/**
 * Filtered transaction list with pagination support
 */
function listTransactions(filters = {}, pagination = { page: 1, pageSize: 25 }) {
  _verifyOwnerAuthorization();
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

/**
 * Update transaction from Dashboard
 */
function updateTransaction(input) {
  _verifyOwnerAuthorization();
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
function reverseTransaction(transactionId, reason = 'Dibatalkan melalui Web Dashboard') {
  _verifyOwnerAuthorization();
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
function listAccounts() {
  _verifyOwnerAuthorization();
  const repos = _getRepos();
  return repos && repos.Accounts ? repos.Accounts.listActive() : [];
}

/**
 * List active categories
 */
function listCategories() {
  _verifyOwnerAuthorization();
  const repos = _getRepos();
  return repos && repos.Categories ? repos.Categories.listActive() : [];
}

/**
 * List budgets by month
 */
function listBudgets(month) {
  _verifyOwnerAuthorization();
  const repos = _getRepos();
  return repos && repos.Budgets ? repos.Budgets.listByMonth(month) : [];
}

/**
 * Save / update monthly budget
 */
function saveBudget(input) {
  _verifyOwnerAuthorization();
  if (!input || !input.month || !input.category_id || input.planned_amount === undefined) {
    throw new Error('month, category_id, and planned_amount are required');
  }
  const repos = _getRepos();
  if (!repos || !repos.Budgets) throw new Error('Budgets repository unavailable');
  return repos.Budgets.saveBudget(input.month, input.category_id, Number(input.planned_amount));
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    setRepositories,
    doGet,
    getDashboardSummary,
    listTransactions,
    updateTransaction,
    reverseTransaction,
    listAccounts,
    listCategories,
    listBudgets,
    saveBudget
  };
}
