import type { AppInfo, DashboardSummary, Transaction, TransactionPage } from './types'

// Synthetic data for local UI development only (npm run dev). Never real finances.
const txns: Transaction[] = [
  { transaction_id: 't1', date: '2026-11-27', type: 'expense', amount: 45000, description: 'Makan siang', category_id: 'cat_food', category_name: 'Food & Beverage', account_name: 'BCA Debit', status: 'confirmed' },
  { transaction_id: 't2', date: '2026-11-26', type: 'expense', amount: 18000, description: 'Kopi susu', category_id: 'cat_food', category_name: 'Food & Beverage', account_name: 'GoPay', status: 'confirmed' },
  { transaction_id: 't3', date: '2026-11-25', type: 'income', amount: 9300000, description: 'Gaji November', category_id: 'cat_salary', category_name: 'Salary', account_name: 'BRI Debit', status: 'confirmed' },
  { transaction_id: 't4', date: '2026-11-24', type: 'transfer', amount: 1000000, description: 'Pindah dana', account_name: 'BRI Debit', to_account_name: 'BCA Debit', status: 'confirmed' },
  { transaction_id: 't5', date: '2026-11-22', type: 'expense', amount: 120000, description: 'Bensin dan parkir', category_id: 'cat_transport', category_name: 'Transportation', account_name: 'Cash', status: 'confirmed' },
  { transaction_id: 't6', date: '2026-11-20', type: 'expense', amount: 350000, description: 'Belanja bulanan', category_id: 'cat_shopping', category_name: 'Shopping', account_name: 'BCA Debit', status: 'reversed' }
]

const delay = <T,>(v: T, ms = 350) => new Promise<T>(r => setTimeout(() => r(v), ms))

export const mockApi = {
  getAppInfo: (): Promise<AppInfo> => delay({ env: 'staging' }, 50),
  dashboardLogin: (password: string) =>
    password ? delay({ token: 'mock.token', expires_at: '2026-12-27T00:00:00.000Z' }) : Promise.reject(new Error('LOGIN_FAILED: Password salah.')),
  getDashboardSummary: (): Promise<DashboardSummary> => delay({
    month: '2026-11',
    summary: { total_income: 9300000, total_expense: 183000, net_cash_flow: 9117000, savings_rate: 0.98 },
    expense_by_category: [
      { category_id: 'cat_transport', category_name: 'Transportation', amount: 120000 },
      { category_id: 'cat_food', category_name: 'Food & Beverage', amount: 63000 }
    ],
    budget_progress: [
      { budget_id: 'b1', category_id: 'cat_food', category_name: 'Food & Beverage', planned_amount: 1500000, actual_spending: 63000, remaining_amount: 1437000, percentage_used: 4, is_over_budget: false },
      { budget_id: 'b2', category_id: 'cat_transport', category_name: 'Transportation', planned_amount: 100000, actual_spending: 120000, remaining_amount: -20000, percentage_used: 120, is_over_budget: true }
    ]
  }),
  listTransactions: (_t: string, filters: { type?: string }): Promise<TransactionPage> => {
    const items = filters.type ? txns.filter(t => t.type === filters.type) : txns
    return delay({ items, total: items.length, page: 1, pageSize: 200, totalPages: 1 })
  },
  reverseTransaction: (_t: string, id: string) => {
    const t = txns.find(x => x.transaction_id === id)
    if (t) t.status = 'reversed'
    return delay({ ok: true })
  }
}
