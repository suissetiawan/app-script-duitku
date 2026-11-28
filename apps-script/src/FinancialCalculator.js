/**
 * Suis Finance Tracker - Financial Calculator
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
  }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = FinancialCalculator;
}
