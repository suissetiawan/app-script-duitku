/**
 * Numi - Financial Calculator
 * Pure domain calculation engine for income, expense, transfers, reversals, and budgets.
 */

const FinancialCalculator = {
  /**
   * Filter out reversed or unconfirmed transactions.
   * Only 'confirmed' status is included in financial aggregates.
   */
  filterActiveTransactions(transactions = []) {
    return transactions.filter(t => t && t.status === 'confirmed');
  },

  /**
   * Calculate financial summary for a set of transactions.
   * Rules:
   * - income: increases income total.
   * - expense: increases expense total.
   * - transfer: strictly EXCLUDED from income and expense.
   * - reversed: strictly EXCLUDED from all aggregates.
   * - integer IDR arithmetic only.
   */
  calculateSummary(transactions = []) {
    const activeTxns = FinancialCalculator.filterActiveTransactions(transactions);

    let totalIncome = 0;
    let totalExpense = 0;
    let totalTransfer = 0;
    const expenseByCategory = {};
    const incomeByCategory = {};
    const expenseByAccount = {};

    for (const t of activeTxns) {
      const amount = t.amount;
      if (typeof amount !== 'number' || !Number.isInteger(amount) || amount <= 0) {
        continue;
      }

      if (t.type === 'income') {
        totalIncome += amount;
        const catId = t.category_id || 'uncategorized';
        incomeByCategory[catId] = (incomeByCategory[catId] || 0) + amount;
      } else if (t.type === 'expense') {
        totalExpense += amount;
        const catId = t.category_id || 'uncategorized';
        expenseByCategory[catId] = (expenseByCategory[catId] || 0) + amount;
        // Paying account (a credit-card purchase counts against the card).
        const accId = t.account_id || 'unknown';
        expenseByAccount[accId] = (expenseByAccount[accId] || 0) + amount;
      } else if (t.type === 'transfer') {
        // Transfers are tracked for movement volume but NEVER added to income or expense totals
        totalTransfer += amount;
      }
    }

    const netCashFlow = totalIncome - totalExpense;

    // Savings rate: (net savings / income), only when income > 0
    let savingsRate = 0;
    if (totalIncome > 0 && netCashFlow > 0) {
      savingsRate = Math.round((netCashFlow / totalIncome) * 10000) / 10000; // e.g. 0.2545 = 25.45%
    }

    return {
      total_income: totalIncome,
      total_expense: totalExpense,
      total_transfer: totalTransfer,
      transfer_count: activeTxns.filter(t => t.type === 'transfer').length,
      reversed_count: transactions.filter(t => t.status === 'reversed').length,
      net_cash_flow: netCashFlow,
      savings_rate: savingsRate,
      expense_by_category: expenseByCategory,
      income_by_category: incomeByCategory,
      expense_by_account: expenseByAccount,
      active_transaction_count: activeTxns.length
    };
  },

  /**
   * Calculate budget progress for a given month and category.
   * @param {number} plannedAmount - Planned integer IDR
   * @param {Array} transactions - All transactions for the month & category
   */
  calculateBudgetProgress(plannedAmount, transactions = []) {
    const activeTxns = FinancialCalculator.filterActiveTransactions(transactions);

    let actualSpending = 0;
    for (const t of activeTxns) {
      if (t.type === 'expense' && typeof t.amount === 'number') {
        actualSpending += t.amount;
      }
    }

    const remaining = plannedAmount - actualSpending;
    const percentageUsed = plannedAmount > 0 
      ? Math.round((actualSpending / plannedAmount) * 10000) / 100 
      : 0;

    return {
      planned_amount: plannedAmount,
      actual_spending: actualSpending,
      remaining_amount: remaining,
      percentage_used: percentageUsed,
      is_over_budget: actualSpending > plannedAmount
    };
  },

  /**
   * Budget pace of one category or account.
   * 'watch' = spending runs more than 10 points ahead of the period (same rule as /numi jatah).
   */
  budgetStatus(planned, spent, elapsedPct) {
    if (!(planned > 0)) return 'no_budget';
    if (spent > planned) return 'over';
    return Math.round((spent / planned) * 100) > elapsedPct + 10 ? 'watch' : 'on_track';
  },

  /**
   * Links budgets, categories and accounts for one period.
   * A category belongs to at most one account (Categories.budget_account_id). Its budget is
   * always measured against its spending from ALL accounts, so the numbers match the budget
   * card; spending from another account shows up there as "outside the allocation".
   * An account's own budget only adds up its allocated categories that have a budget.
   * @param {Object} input { transactions, categories, accounts, budgets, elapsed_pct }
   */
  accountBudgets(input) {
    const elapsedPct = input.elapsed_pct;
    const catById = {};
    (input.categories || []).forEach(c => { catById[c.category_id] = c; });
    const accById = {};
    (input.accounts || []).forEach(a => { accById[a.account_id] = a; });

    const planned = {};
    (input.budgets || []).forEach(b => {
      const amount = Number(b.planned_amount);
      if (Number.isInteger(amount) && amount > 0) planned[b.category_id] = (planned[b.category_id] || 0) + amount;
    });

    const spentByCategory = {};
    const spentByAccount = {};  // account → total
    const spentByPair = {};     // account → category → amount
    let totalExpense = 0;
    FinancialCalculator.filterActiveTransactions(input.transactions || []).forEach(t => {
      if (t.type !== 'expense' || !Number.isInteger(t.amount) || t.amount <= 0) return;
      const cat = t.category_id || 'uncategorized';
      const acc = t.account_id || 'unknown';
      totalExpense += t.amount;
      spentByCategory[cat] = (spentByCategory[cat] || 0) + t.amount;
      spentByAccount[acc] = (spentByAccount[acc] || 0) + t.amount;
      spentByPair[acc] = spentByPair[acc] || {};
      spentByPair[acc][cat] = (spentByPair[acc][cat] || 0) + t.amount;
    });

    // An account that no longer exists counts as "not allocated".
    const homeOf = (catId) => {
      const id = catById[catId] ? String(catById[catId].budget_account_id || '') : '';
      return accById[id] ? id : '';
    };
    const accountName = (id) => (accById[id] ? accById[id].account_name : (id === 'unknown' ? 'Tanpa rekening' : id));
    const row = (catId, accId) => {
      const plan = planned[catId] || 0;
      const total = spentByCategory[catId] || 0;
      const here = (spentByPair[accId] || {})[catId] || 0;
      const home = homeOf(catId);
      return {
        category_id: catId,
        category_name: catById[catId] ? catById[catId].category_name : (catId === 'uncategorized' ? 'Tanpa kategori' : catId),
        planned: plan,
        spent_here: here,
        spent_elsewhere: total - here,
        spent_total: total,
        remaining: plan - total,
        used_pct: plan > 0 ? Math.round((total / plan) * 100) : 0,
        status: FinancialCalculator.budgetStatus(plan, total, elapsedPct),
        budget_account_id: home,
        budget_account_name: home ? accountName(home) : ''
      };
    };

    const relevant = Object.keys(Object.assign({}, planned, spentByCategory));
    const accountIds = Object.keys(spentByAccount);
    relevant.forEach(catId => {
      const home = homeOf(catId);
      if (home && accountIds.indexOf(home) === -1) accountIds.push(home);
    });

    const accounts = accountIds.map(id => {
      const allocated = relevant.filter(c => homeOf(c) === id).map(c => row(c, id))
        .sort((a, b) => b.used_pct - a.used_pct || b.spent_total - a.spent_total);
      const outside = Object.keys(spentByPair[id] || {}).filter(c => homeOf(c) !== id).map(c => row(c, id))
        .sort((a, b) => b.spent_here - a.spent_here);
      const budgeted = allocated.filter(c => c.planned > 0);
      const plan = budgeted.reduce((s, c) => s + c.planned, 0);
      const used = budgeted.reduce((s, c) => s + c.spent_total, 0);
      let status = FinancialCalculator.budgetStatus(plan, used, elapsedPct);
      // A healthy total must not hide a category that needs attention.
      if (status === 'on_track' && budgeted.some(c => c.status !== 'on_track')) status = 'watch';
      const amount = spentByAccount[id] || 0;
      return {
        account_id: id,
        account_name: accountName(id),
        amount,
        share_pct: totalExpense > 0 ? Math.round((amount / totalExpense) * 100) : 0,
        planned: plan,
        used,
        remaining: plan - used,
        used_pct: plan > 0 ? Math.round((used / plan) * 100) : 0,
        status,
        allocated,
        outside
      };
    }).sort((a, b) => b.amount - a.amount || b.planned - a.planned);

    return {
      elapsed_pct: elapsedPct,
      accounts,
      unallocated: Object.keys(planned).filter(c => !homeOf(c)).map(c => row(c, ''))
        .map(c => ({ category_id: c.category_id, category_name: c.category_name, planned: c.planned }))
    };
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = FinancialCalculator;
}
