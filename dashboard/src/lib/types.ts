export type TxnType = 'income' | 'expense' | 'transfer'
export type PeriodMode = 'monthly' | 'payday'

export interface PeriodConfig {
  mode: PeriodMode
  payday_day: number
}

export interface PeriodInfo extends PeriodConfig {
  from: string
  to: string
  days?: number
}

export interface Summary {
  total_income: number
  total_expense: number
  net_cash_flow: number
  savings_rate: number
}

export interface AccountAmount {
  account_id: string
  account_name: string
  amount: number
  share_pct: number
}

export type BudgetStatus = 'over' | 'watch' | 'on_track' | 'no_budget'

/** One category seen from one account. Budget numbers use spending from every account. */
export interface AccountBudgetCategory {
  category_id: string
  category_name: string
  planned: number
  spent_here: number
  spent_elsewhere: number
  spent_total: number
  remaining: number
  used_pct: number
  status: BudgetStatus
  budget_account_id: string
  budget_account_name: string
}

export interface AccountBudget extends AccountAmount {
  planned: number
  used: number
  remaining: number
  used_pct: number
  status: BudgetStatus
  /** Categories whose budget is allocated to this account. */
  allocated: AccountBudgetCategory[]
  /** Categories paid from this account but not allocated to it. */
  outside: AccountBudgetCategory[]
}

export interface AccountBudgets {
  elapsed_pct: number
  accounts: AccountBudget[]
  unallocated: { category_id: string; category_name: string; planned: number }[]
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
  period?: PeriodInfo
  summary: Summary
  expense_by_category: CategoryAmount[]
  expense_by_account?: AccountAmount[]
  account_budgets?: AccountBudgets
  budget_progress: BudgetProgress[]
}

export interface TodayCategory {
  category_id: string
  category_name: string
  amount: number
  daily_limit: number
  is_over_limit: boolean
}

export interface TodaySnapshot {
  date: string
  total_expense: number
  total_income: number
  transaction_count: number
  categories: TodayCategory[]
  accounts?: AccountAmount[]
}

export interface MonthlyReview {
  month: string
  period_mode?: PeriodMode
  payday_day?: number
  period_from?: string
  period_to?: string
  counted_to?: string
  is_month_to_date?: boolean
  days_counted?: number | null
  /** null when nothing is saved yet (saved_only lookup). */
  review: { summary: string; highlights: string[]; suggestions: string[]; generated_at: string; reused?: boolean } | null
}

export interface PeriodCategory { category_id: string; category_name: string; amount: number; share_pct: number }

export interface MonthFacts {
  month: string
  month_label: string
  period_mode?: PeriodMode
  payday_day?: number
  period_from?: string
  period_to?: string
  counted_to?: string
  is_month_to_date: boolean
  days_counted: number
  days_in_month: number
  total_income: number
  total_expense: number
  net_cash_flow: number
  savings_rate_pct: number
  transaction_count: number
  daily_average_expense: number
  previous: { month: string; total_income: number; total_expense: number; expense_change_pct: number | null }
  categories: (PeriodCategory & { previous_amount: number; change_pct: number | null })[]
  accounts?: AccountAmount[]
  budgets: { category_id: string; category_name: string; planned: number; actual: number; remaining: number; used_pct: number; is_over: boolean }[]
  over_limit_days: { category_name: string; days: number }[]
  top_expenses: { date: string; amount: number; description: string; category_name: string }[]
}

export type ReportPeriod = 'today' | 'yesterday' | 'week' | 'month'
export type Report =
  | ({ kind: 'day' } & TodaySnapshot)
  | { kind: 'period'; from: string; to: string; total_expense: number; total_income: number; transaction_count: number; categories: PeriodCategory[]; accounts?: AccountAmount[] }
  | ({ kind: 'month' } & MonthFacts)

export interface PeriodProgress {
  is_current: boolean
  days_counted: number
  days_in_month: number
  days_left: number
  elapsed_pct: number
}

export interface DailyTrendPoint {
  date: string
  amount: number
}

export interface CoffeePlace { name: string; count: number; amount: number }

export interface CoffeePurchase {
  transaction_id: string
  date: string
  amount: number
  description: string
  merchant_name: string
  category_name: string
}

/** Coffee spending for one period (a read-only view of expense transactions). */
export interface CoffeeStats {
  month: string
  month_label: string
  period_mode: PeriodMode
  payday_day: number
  period_from: string
  period_to: string
  counted_to: string
  is_month_to_date: boolean
  days_counted: number
  days_in_month: number
  total: number
  count: number
  average: number
  coffee_days: number
  daily_average: number
  share_pct: number
  /** Owner-set daily coffee budget in rupiah; 0 = no budget. */
  daily_budget: number
  /** Coffee bought today; null when the period is not the running one. */
  today: { date: string; total: number; count: number } | null
  /** Days in the counted window above daily_budget (0 without a budget). */
  over_budget_days: number
  previous: { month: string; total: number; count: number; change_pct: number | null }
  biggest: CoffeePurchase | null
  /** Most repeated menu, else most visited place (2+ times); null when nothing repeats. */
  favorite?: { kind: 'menu' | 'place'; name: string; count: number } | null
  places: CoffeePlace[]
  daily: (DailyTrendPoint & { count: number })[]
  recent: CoffeePurchase[]
}

export type CreditCardStatus = 'unconfigured' | 'paid' | 'upcoming' | 'due_soon' | 'overdue'

export interface CreditCardBill {
  installment_due?: number
  deferred_principal?: number
  account_id: string
  account_name: string
  institution: string
  configured: boolean
  statement_day: number
  due_day: number
  opening_balance: number
  last_statement_date: string | null
  next_statement_date: string | null
  due_date: string | null
  days_to_due: number | null
  status: CreditCardStatus
  /** The printed bill, what was paid on it since, and what is still due. */
  statement_amount: number
  paid_since_statement: number
  remaining_statement: number
  /** Purchases since the last statement minus early payments/credit; prints on next_statement_date. */
  running_amount: number
  total_outstanding: number
  /** Breakdown of the running cycle (day after last statement through today; optional for older backends). */
  cycle_start_date?: string | null
  cycle_charges?: number
  paid_early?: number
  prior_credit?: number
  overpaid_amount?: number
}

export interface CreditCardBills {
  today: string
  has_cards: boolean
  cards: CreditCardBill[]
  totals: { remaining_statement: number; running_amount: number; total_outstanding: number }
}

export interface OverviewAccount {
  card_style?: string
  account_id: string
  account_name: string
  account_type: AccountType | string
}

export interface OverviewCategory {
  category_id: string
  category_name: string
  category_type: 'expense' | 'income'
}

export interface TransactionInput {
  transaction_id?: string
  type: TxnType
  date: string
  amount: number
  description: string
  category_id?: string
  account_id: string
  to_account_id?: string
}

/** One round trip for the overview page (getOverview on the server). */
export interface Overview {
  month: string
  period?: PeriodInfo
  period_progress?: PeriodProgress
  daily_trend?: DailyTrendPoint[]
  accounts?: OverviewAccount[]
  categories?: OverviewCategory[]
  summary: DashboardSummary
  transactions: { items: Transaction[]; total: number; truncated: boolean }
  today?: TodaySnapshot
  /** Missing on older servers, null when it failed: the card then loads by itself. */
  coffee?: CoffeeStats | null
  card_bills?: CreditCardBills | null
  generated_at: string
  cached?: boolean
}

export interface AppInfo {
  env: 'production' | 'staging'
}

export type AccountType = 'bank' | 'cash' | 'credit_card' | 'ewallet' | 'investment' | 'other'

export interface Account {
  statement_check?: '' | { date: string; amount: number | null; includePayments: boolean }
  installments?: '' | { transaction_id: string; first: string; months: number; monthly: number }[]
  card_style?: string
  account_id: string
  account_name: string
  account_type: AccountType
  institution?: string
  aliases?: string
  ai_notes?: string
  is_active: boolean | string
  /** Credit cards only: day of month the statement is printed (1-31), due day, and debt from before Numi. */
  statement_day?: number | string
  due_day?: number | string
  opening_balance?: number | string
}

export interface Category {
  category_id: string
  category_name: string
  category_type: 'expense' | 'income'
  keywords?: string
  ai_notes?: string
  daily_limit?: number | string
  /** Expense only: account that carries this category's budget, in every period. Empty = not allocated. */
  budget_account_id?: string
  is_active: boolean | string
}

export interface NotificationSettings {
  report_enabled: boolean
  report_time: string
  report_day: 'today' | 'yesterday'
  alerts_enabled: boolean
  notify_channel: 'slack'
  notify_target: string
  monthly_enabled: boolean
  monthly_day: number
  monthly_time: string
  monthly_ai: boolean
}

export interface NotificationStatus {
  trigger_installed: boolean
  gateway_configured: boolean
  last_report_date: string | null
  monthly_trigger_installed?: boolean
  last_monthly_report?: string | null
}

export interface ConfigItem {
  name: string
  required: boolean
  status: 'OK' | 'MISSING' | 'DEFAULT'
  description: string
}

export interface Settings {
  env: 'production' | 'staging'
  accounts: Account[]
  categories: Category[]
  config: ConfigItem[]
  notifications: NotificationSettings
  notification_status: NotificationStatus
  period?: PeriodConfig
}

export interface Budget {
  budget_id: string
  month: string
  category_id: string
  planned_amount: number
}

export type DebtType = 'payable' | 'receivable'
export type DebtStatus = 'open' | 'partial' | 'settled' | 'cancelled'

export interface DebtPayment {
  payment_id: string
  debt_id: string
  date: string
  amount: number
  notes?: string
  status: 'confirmed' | 'reversed'
  created_at: string
}

export interface DebtRecord {
  debt_id: string
  debt_type: DebtType
  counterparty: string
  description: string
  principal_amount: number
  paid_amount: number
  remaining_amount: number
  due_date?: string
  status: DebtStatus
  notes?: string
  created_at: string
  updated_at: string
  payments: DebtPayment[]
}

export interface DebtSummary {
  total_receivable_open: number
  total_payable_open: number
  net_position: number
  open_receivable_count: number
  open_payable_count: number
  overdue_count: number
}

export interface DebtsView {
  items: DebtRecord[]
  summary: DebtSummary
}

export interface DebtInput {
  debt_type: DebtType
  counterparty: string
  description?: string
  principal_amount: number
  due_date?: string
  notes?: string
}

export interface DebtPaymentInput {
  debt_id: string
  amount: number
  date?: string
  notes?: string
}

export const isActive = (v: boolean | string | undefined) => v === true || String(v).toUpperCase() === 'TRUE'
