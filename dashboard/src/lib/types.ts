export type TxnType = 'income' | 'expense' | 'transfer'

export interface Summary {
  total_income: number
  total_expense: number
  net_cash_flow: number
  savings_rate: number
}

export interface CategoryAmount {
  category_id: string
  category_name: string
  amount: number
}

export interface BudgetProgress {
  budget_id: string
  category_id: string
  category_name: string
  planned_amount: number
  actual_spending: number
  remaining_amount: number
  percentage_used: number
  is_over_budget: boolean
}

export interface Transaction {
  transaction_id: string
  date: string
  type: TxnType
  amount: number
  description?: string
  merchant_name?: string
  category_id?: string
  category_name?: string
  account_id?: string
  account_name?: string
  to_account_id?: string
  to_account_name?: string
  status: 'confirmed' | 'reversed' | string
}

export interface DashboardSummary {
  month: string
  summary: Summary
  expense_by_category: CategoryAmount[]
  budget_progress: BudgetProgress[]
}

export interface TransactionPage {
  items: Transaction[]
  total: number
  page: number
  pageSize: number
  totalPages: number
}

export interface AppInfo {
  env: 'production' | 'staging'
}
