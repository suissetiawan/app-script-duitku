import type {
  Account, AppInfo, Budget, Category, CoffeePurchase, CoffeeStats, CreditCardBill, CreditCardBills, DashboardSummary,
  DebtInput, DebtPayment, DebtPaymentInput, DebtRecord, DebtsView,
  MonthlyReview, NotificationSettings, Overview, PeriodConfig, Report,
  Settings, Transaction, TransactionInput
} from './types'
import { periodForDate, periodRange, shiftDateYmd } from './format'

// Synthetic data for local UI development only (npm run dev). Never real finances.
const txns: Transaction[] = [
  { transaction_id: 'demo_cc', date: '2026-11-12', type: 'expense', amount: 450000, description: 'Kursi kerja', category_id: 'cat_subs', category_name: 'Langganan', account_id: 'acc_cc_bca', account_name: 'Kartu BCA', status: 'confirmed' },
  { transaction_id: 't1', date: '2026-11-27', type: 'expense', amount: 45000, description: 'Makan siang', category_id: 'cat_food', category_name: 'Food & Beverage', account_id: 'acc_bca_debit', account_name: 'BCA Debit', status: 'confirmed' },
  { transaction_id: 't2', date: '2026-11-26', type: 'expense', amount: 18000, description: 'Kopi susu', category_id: 'cat_food', category_name: 'Food & Beverage', account_id: 'acc_gopay', account_name: 'GoPay', status: 'confirmed' },
  { transaction_id: 't3', date: '2026-11-25', type: 'income', amount: 9300000, description: 'Gaji November', category_id: 'cat_salary', category_name: 'Salary', account_id: 'acc_bca_debit', account_name: 'BCA Debit', status: 'confirmed' },
  { transaction_id: 't4', date: '2026-11-24', type: 'transfer', amount: 1000000, description: 'Pindah dana', account_id: 'acc_bca_debit', account_name: 'BCA Debit', to_account_id: 'acc_gopay', to_account_name: 'GoPay', status: 'confirmed' },
  { transaction_id: 't5', date: '2026-11-22', type: 'expense', amount: 120000, description: 'Bensin dan parkir', category_id: 'cat_transport', category_name: 'Transportation', account_id: 'acc_cash', account_name: 'Cash', status: 'confirmed' },
  { transaction_id: 't6', date: '2026-11-20', type: 'expense', amount: 350000, description: 'Belanja bulanan', category_id: 'cat_food', category_name: 'Food & Beverage', account_id: 'acc_bca_debit', account_name: 'BCA Debit', status: 'reversed' }
]

const accounts: Account[] = [
  { account_id: 'acc_cash', account_name: 'Cash', account_type: 'cash', aliases: 'tunai, cash', is_active: true },
  { account_id: 'acc_bca_debit', account_name: 'BCA Debit', account_type: 'bank', institution: 'BCA', aliases: 'bca, m-bca, qris bca', is_active: true },
  { account_id: 'acc_gopay', account_name: 'GoPay', account_type: 'ewallet', aliases: 'gopay', ai_notes: 'Dipakai untuk ojek dan jajan', is_active: true },
  { account_id: 'acc_cc_bca', account_name: 'Kartu BCA', card_style: 'auto:bca:visa:on', account_type: 'credit_card', institution: 'BCA', aliases: 'kartu bca, cc bca', statement_day: 4, due_day: 1, opening_balance: '', is_active: true },
  { account_id: 'acc_cc_demo', account_name: 'Kartu Demo', card_style: 'auto:bni:mastercard:on', account_type: 'credit_card', opening_balance: '', is_active: true },
  { account_id: 'acc_cc_travel', account_name: 'Kartu Liburan', card_style: 'auto:mandiri:visa:off', account_type: 'credit_card', is_active: true },
  { account_id: 'acc_cc_daily', account_name: 'Kartu Harian', card_style: 'auto:bri:mastercard:on', account_type: 'credit_card', is_active: true },
  { account_id: 'acc_old', account_name: 'Rekening Lama', account_type: 'bank', is_active: false }
]
const categories: Category[] = [
  { category_id: 'cat_food', category_name: 'Food & Beverage', category_type: 'expense', keywords: 'makan, minum, kopi', daily_limit: 100000, budget_account_id: 'acc_bca_debit', is_active: true },
  { category_id: 'cat_transport', category_name: 'Transportation', category_type: 'expense', keywords: 'bensin, parkir, tol', budget_account_id: 'acc_cash', is_active: true },
  { category_id: 'cat_subs', category_name: 'Langganan', category_type: 'expense', budget_account_id: 'acc_cc_bca', ai_notes: 'Netflix, Spotify, iCloud', is_active: true },
  { category_id: 'cat_salary', category_name: 'Salary', category_type: 'income', keywords: 'gaji', is_active: true }
]
let notifications: NotificationSettings = {
  report_enabled: true, report_time: '21:00', report_day: 'today', alerts_enabled: true, notify_channel: 'slack', notify_target: 'C0123ABCD',
  monthly_enabled: true, monthly_day: 1, monthly_time: '08:00', monthly_ai: true
}
let periodConfig: PeriodConfig = { mode: 'monthly', payday_day: 25 }
let coffeeDailyBudget = 30000
const budgets: Budget[] = [{ budget_id: 'b1', month: '2026-11', category_id: 'cat_food', planned_amount: 1500000 }]
let debts: DebtRecord[] = [
  {
    debt_id: 'dbt_1',
    debt_type: 'receivable',
    counterparty: 'Budi',
    description: 'Talangin makan tim',
    principal_amount: 350000,
    paid_amount: 150000,
    remaining_amount: 200000,
    due_date: '2026-12-15',
    status: 'partial',
    notes: '',
    created_at: '2026-11-20T10:00:00Z',
    updated_at: '2026-11-25T10:00:00Z',
    payments: [
      { payment_id: 'dpm_1', debt_id: 'dbt_1', date: '2026-11-25', amount: 150000, notes: 'Transfer BCA', status: 'confirmed', created_at: '2026-11-25T10:00:00Z' }
    ]
  },
  {
    debt_id: 'dbt_2',
    debt_type: 'payable',
    counterparty: 'Andi',
    description: 'Titip belanja elektronik',
    principal_amount: 500000,
    paid_amount: 0,
    remaining_amount: 500000,
    due_date: '2026-12-20',
    status: 'open',
    notes: '',
    created_at: '2026-11-24T12:00:00Z',
    updated_at: '2026-11-24T12:00:00Z',
    payments: []
  }
]

const delay = <T,>(v: T, ms = 350) => new Promise<T>(r => setTimeout(() => r(v), ms))

export const mockApi = {
  getAppInfo: (): Promise<AppInfo> => delay({ env: 'staging' }, 50),
  dashboardLogin: (pin: string) =>
    pin === '480913' ? delay({ token: 'mock.token', expires_at: '2026-12-27T00:00:00.000Z' }) : Promise.reject(new Error('LOGIN_FAILED: PIN salah. Demo: 480913.')),
  getDashboardSummary: (): Promise<DashboardSummary> => delay({
    month: '2026-11',
    summary: { total_income: 9300000, total_expense: 183000, net_cash_flow: 9117000, savings_rate: 0.98 },
    expense_by_account: [
      { account_id: 'acc_cash', account_name: 'Cash', amount: 120000, share_pct: 66 },
      { account_id: 'acc_bca_debit', account_name: 'BCA Debit', amount: 45000, share_pct: 25 },
      { account_id: 'acc_gopay', account_name: 'GoPay', amount: 18000, share_pct: 10 }
    ],
    account_budgets: {
      elapsed_pct: 93,
      unallocated: [],
      accounts: [
        {
          account_id: 'acc_cash', account_name: 'Cash', amount: 120000, share_pct: 66, planned: 100000, used: 120000, remaining: -20000, used_pct: 120, status: 'over',
          allocated: [{ category_id: 'cat_transport', category_name: 'Transportation', planned: 100000, spent_here: 120000, spent_elsewhere: 0, spent_total: 120000, remaining: -20000, used_pct: 120, status: 'over', budget_account_id: 'acc_cash', budget_account_name: 'Cash' }],
          outside: []
        },
        {
          account_id: 'acc_bca_debit', account_name: 'BCA Debit', amount: 45000, share_pct: 25, planned: 1500000, used: 63000, remaining: 1437000, used_pct: 4, status: 'on_track',
          allocated: [{ category_id: 'cat_food', category_name: 'Food & Beverage', planned: 1500000, spent_here: 45000, spent_elsewhere: 18000, spent_total: 63000, remaining: 1437000, used_pct: 4, status: 'on_track', budget_account_id: 'acc_bca_debit', budget_account_name: 'BCA Debit' }],
          outside: []
        },
        {
          account_id: 'acc_gopay', account_name: 'GoPay', amount: 18000, share_pct: 10, planned: 0, used: 0, remaining: 0, used_pct: 0, status: 'no_budget',
          allocated: [],
          outside: [{ category_id: 'cat_food', category_name: 'Food & Beverage', planned: 1500000, spent_here: 18000, spent_elsewhere: 45000, spent_total: 63000, remaining: 1437000, used_pct: 4, status: 'on_track', budget_account_id: 'acc_bca_debit', budget_account_name: 'BCA Debit' }]
        },
        {
          account_id: 'acc_cc_bca', account_name: 'Kartu BCA', amount: 0, share_pct: 0, planned: 200000, used: 0, remaining: 200000, used_pct: 0, status: 'on_track',
          allocated: [{ category_id: 'cat_subs', category_name: 'Langganan', planned: 200000, spent_here: 0, spent_elsewhere: 0, spent_total: 0, remaining: 200000, used_pct: 0, status: 'on_track', budget_account_id: 'acc_cc_bca', budget_account_name: 'Kartu BCA' }],
          outside: []
        }
      ]
    },
    expense_by_category: [
      { category_id: 'cat_transport', category_name: 'Transportation', amount: 120000 },
      { category_id: 'cat_food', category_name: 'Food & Beverage', amount: 63000 }
    ],
    budget_progress: [
      { budget_id: 'b1', category_id: 'cat_food', category_name: 'Food & Beverage', planned_amount: 1500000, actual_spending: 63000, remaining_amount: 1437000, percentage_used: 4, is_over_budget: false },
      { budget_id: 'b2', category_id: 'cat_transport', category_name: 'Transportation', planned_amount: 100000, actual_spending: 120000, remaining_amount: -20000, percentage_used: 120, is_over_budget: true },
      { budget_id: 'b3', category_id: 'cat_subs', category_name: 'Langganan', planned_amount: 200000, actual_spending: 0, remaining_amount: 200000, percentage_used: 0, is_over_budget: false }
    ]
  }),
  getOverview: async (_t: string, filters: { month?: string }): Promise<Overview> => {
    const summary = await mockApi.getDashboardSummary()
    const month = filters.month || periodForDate('2026-11-28', periodConfig)
    const range = periodRange(month, periodConfig)
    const items = txns.filter(t => t.date >= range.from && t.date <= range.to).map(x => ({ ...x }))
    const today = {
      date: '2026-11-28', total_expense: 163000, total_income: 0, transaction_count: 3,
      categories: [
        { category_id: 'cat_food', category_name: 'Food & Beverage', amount: 118000, daily_limit: 100000, is_over_limit: true },
        { category_id: 'cat_transport', category_name: 'Transportation', amount: 45000, daily_limit: 0, is_over_limit: false },
        { category_id: 'cat_coffee', category_name: 'Kopi', amount: 0, daily_limit: 30000, is_over_limit: false }
      ]
    }
    const period = { ...periodConfig, ...range }
    const dailyTotals: Record<string, number> = {}
    items.forEach(t => {
      if (t.status === 'confirmed' && t.type === 'expense') dailyTotals[t.date] = (dailyTotals[t.date] || 0) + t.amount
    })
    const daily_trend = Array.from({ length: range.days }, (_, i) => {
      const date = shiftDateYmd(range.from, i)
      return { date, amount: dailyTotals[date] || 0 }
    })
    const activeAccounts = accounts.filter(a => a.is_active).map(({ account_id, account_name, account_type, card_style }) => ({ account_id, account_name, account_type, card_style }))
    const activeCategories = categories.filter(c => c.is_active).map(({ category_id, category_name, category_type }) => ({ category_id, category_name, category_type }))
    const isCurrent = month === periodForDate('2026-11-28', periodConfig)
    const daysCounted = isCurrent ? Math.min(range.days, 28) : range.days
    const period_progress = {
      is_current: isCurrent,
      days_counted: daysCounted,
      days_in_month: range.days,
      days_left: isCurrent ? Math.max(1, range.days - daysCounted + 1) : 0,
      elapsed_pct: Math.round((daysCounted / range.days) * 100)
    }
    const [coffee, card_bills] = await Promise.all([mockApi.getCoffeeStats(_t, { month }), mockApi.getCreditCardBills()])
    return delay({
      coffee, card_bills,
      month, period, period_progress, daily_trend, accounts: activeAccounts, categories: activeCategories,
      summary: { ...summary, month, period }, transactions: { items, total: items.length, truncated: false }, today, generated_at: new Date().toISOString()
    }, 600)
  },
  dashboardChangePin: (_t: string, current: string, next: string) =>
    current && next ? delay({ token: 'mock.token', expires_at: '2026-12-27T00:00:00.000Z' }) : Promise.reject(new Error('INVALID_PIN: PIN tidak valid.')),
  getSettings: (): Promise<Settings> => delay({
    env: 'staging',
    accounts,
    categories,
    config: [
      { name: 'GEMINI_API_KEY', required: true, status: 'OK', description: 'API key Gemini (Google AI Studio).' },
      { name: 'GATEWAY_SHARED_SECRET', required: true, status: 'OK', description: 'Secret HMAC; harus sama dengan Worker.' },
      { name: 'SPREADSHEET_ID', required: true, status: 'OK', description: 'ID Google Sheet database.' },
      { name: 'DASHBOARD_PIN', required: true, status: 'OK', description: 'PIN login dashboard, 6 digit.' },
      { name: 'APP_ENV', required: false, status: 'OK', description: 'Isi "staging" di project staging.' },
      { name: 'GATEWAY_URL', required: false, status: 'OK', description: 'URL Worker untuk laporan & alert.' },
      { name: 'GEMINI_MODEL', required: false, status: 'DEFAULT', description: 'Model Gemini utama.' }
    ],
    notifications,
    notification_status: { trigger_installed: notifications.report_enabled, gateway_configured: true, last_report_date: '2026-11-27|today' },
    period: periodConfig
  }),
  savePeriodSettings: (_t: string, input: PeriodConfig) => {
    periodConfig = { ...input }
    return delay(periodConfig)
  },
  saveNotificationSettings: (_t: string, input: NotificationSettings) => {
    notifications = { ...input }
    return delay({ settings: notifications, schedule: { scheduled: input.report_enabled, time: input.report_time } })
  },
  sendTestReport: () => delay({ sent: true, date: '2026-11-28' }, 800),
  getReport: (_t: string, f: { period: string; month?: string }): Promise<Report> => {
    const cats = [
      { category_id: 'cat_food', category_name: 'Food & Beverage', amount: 118000, share_pct: 72 },
      { category_id: 'cat_transport', category_name: 'Transportation', amount: 45000, share_pct: 28 }
    ]
    if (f.period === 'today' || f.period === 'yesterday') {
      return delay({ kind: 'day', date: f.period === 'today' ? '2026-11-28' : '2026-11-27', total_expense: 163000, total_income: 0, transaction_count: 3,
        categories: [
          { category_id: 'cat_food', category_name: 'Food & Beverage', amount: 118000, daily_limit: 100000, is_over_limit: true },
          { category_id: 'cat_transport', category_name: 'Transportation', amount: 45000, daily_limit: 0, is_over_limit: false }
        ] })
    }
    if (f.period === 'week') return delay({ kind: 'period', from: '2026-11-23', to: '2026-11-28', total_expense: 412000, total_income: 0, transaction_count: 9, categories: cats, accounts: [
      { account_id: 'acc_cash', account_name: 'Cash', amount: 120000, share_pct: 66 },
      { account_id: 'acc_bca_debit', account_name: 'BCA Debit', amount: 63000, share_pct: 34 }
    ], })
    const month = f.month || periodForDate('2026-11-28', periodConfig)
    const range = periodRange(month, periodConfig)
    return delay({
      kind: 'month', month, month_label: 'November 2026', period_mode: periodConfig.mode, payday_day: periodConfig.payday_day,
      period_from: range.from, period_to: range.to, counted_to: '2026-11-28',
      is_month_to_date: month === periodForDate('2026-11-28', periodConfig), days_counted: 28, days_in_month: range.days,
      total_income: 9300000, total_expense: 183000, net_cash_flow: 9117000, savings_rate_pct: 98, transaction_count: 6, daily_average_expense: 6536,
      previous: { month: '2026-10', total_income: 9300000, total_expense: 240000, expense_change_pct: -24 },
      categories: [
        { category_id: 'cat_transport', category_name: 'Transportation', amount: 120000, share_pct: 66, previous_amount: 90000, change_pct: 33 },
        { category_id: 'cat_food', category_name: 'Food & Beverage', amount: 63000, share_pct: 34, previous_amount: 150000, change_pct: -58 }
      ],
      accounts: [
      { account_id: 'acc_cash', account_name: 'Cash', amount: 120000, share_pct: 66 },
      { account_id: 'acc_bca_debit', account_name: 'BCA Debit', amount: 63000, share_pct: 34 }
    ],
      budgets: [
        { category_id: 'cat_transport', category_name: 'Transportation', planned: 100000, actual: 120000, remaining: -20000, used_pct: 120, is_over: true },
        { category_id: 'cat_food', category_name: 'Food & Beverage', planned: 1500000, actual: 63000, remaining: 1437000, used_pct: 4, is_over: false }
      ],
      over_limit_days: [{ category_name: 'Food & Beverage', days: 2 }],
      top_expenses: [
        { date: '2026-11-22', amount: 120000, description: 'Bensin dan parkir', category_name: 'Transportation' },
        { date: '2026-11-27', amount: 45000, description: 'Makan siang', category_name: 'Food & Beverage' }
      ]
    })
  },
  sendTestMonthlyReport: () => delay({ sent: true, month: '2026-10', ai_error: null }, 1500),
  getMonthlyReview: (_t: string, filters: { month: string; saved_only?: boolean }): Promise<MonthlyReview> => filters.saved_only
    ? delay({ month: filters.month, review: null }, 200)
    : delay({
    month: filters.month, is_month_to_date: true, days_counted: 28,
    review: {
      summary: 'Pengeluaran sampai tanggal 28 Rp183.000, jauh di bawah pemasukan, jadi tabungan bulan ini sangat baik.',
      highlights: ['Transportation sudah 120% dari anggaran Rp100.000.', 'Food & Beverage baru 4% dari anggaran.'],
      suggestions: ['Naikkan anggaran Transportation ke angka yang lebih realistis, atau atur batas harian.', 'Pertahankan pola makan di rumah seperti bulan ini.'],
      generated_at: new Date().toISOString()
    }
  }, 1800),
  saveAccount: (_t: string, input: Partial<Account>) => {
    const i = accounts.findIndex(a => a.account_id === input.account_id)
    const row = { ...(i >= 0 ? accounts[i] : { account_id: `acc_${Date.now()}` }), ...input } as Account
    if (i >= 0) accounts[i] = row; else accounts.push(row)
    return delay(row)
  },
  listTransactions: (_t: string, filters: { account_id: string }) =>
    delay({ items: txns.filter(t => t.account_id === filters.account_id && t.type === 'expense' && t.status === 'confirmed') }),
  saveCategory: (_t: string, input: Partial<Category>) => {
    const i = categories.findIndex(c => c.category_id === input.category_id)
    const row = { ...(i >= 0 ? categories[i] : { category_id: `cat_${Date.now()}` }), ...input } as Category
    if (i >= 0) categories[i] = row; else categories.push(row)
    return delay(row)
  },
  listBudgetSettings: (_t: string, month: string) => delay(budgets.filter(b => b.month === month)),
  saveBudgetSetting: (_t: string, input: { month: string; category_id: string; planned_amount: number }) => {
    const i = budgets.findIndex(b => b.month === input.month && b.category_id === input.category_id)
    const row = { budget_id: `bgt_${input.month}_${input.category_id}`, ...input }
    if (i >= 0) budgets[i] = row; else budgets.push(row)
    return delay(row)
  },
  createTransaction: (_t: string, input: TransactionInput) => {
    const cat = categories.find(c => c.category_id === input.category_id)
    const acc = accounts.find(a => a.account_id === input.account_id)
    const toAcc = accounts.find(a => a.account_id === input.to_account_id)
    const created: Transaction = {
      transaction_id: `t_${Date.now()}`,
      date: input.date,
      type: input.type,
      amount: input.amount,
      description: input.description,
      category_id: input.type === 'transfer' ? '' : input.category_id,
      category_name: input.type === 'transfer' ? '' : cat?.category_name,
      account_id: input.account_id,
      account_name: acc?.account_name,
      to_account_id: input.type === 'transfer' ? input.to_account_id : '',
      to_account_name: input.type === 'transfer' ? toAcc?.account_name : '',
      status: 'confirmed'
    }
    txns.unshift(created)
    return delay({ transaction: created, alerts: [] })
  },
  updateTransaction: (_t: string, input: TransactionInput & { transaction_id: string }) => {
    const target = txns.find(x => x.transaction_id === input.transaction_id)
    if (!target) return Promise.reject(new Error('VALIDATION_FAILED: Transaksi tidak ditemukan.'))
    const cat = categories.find(c => c.category_id === input.category_id)
    const acc = accounts.find(a => a.account_id === input.account_id)
    const toAcc = accounts.find(a => a.account_id === input.to_account_id)
    Object.assign(target, {
      type: input.type,
      date: input.date,
      amount: input.amount,
      description: input.description,
      category_id: input.type === 'transfer' ? '' : input.category_id,
      category_name: input.type === 'transfer' ? '' : cat?.category_name,
      account_id: input.account_id,
      account_name: acc?.account_name,
      to_account_id: input.type === 'transfer' ? input.to_account_id : '',
      to_account_name: input.type === 'transfer' ? toAcc?.account_name : ''
    })
    return delay({ ...target })
  },
  reverseTransaction: (_t: string, id: string) => {
    const t = txns.find(x => x.transaction_id === id)
    if (t) t.status = 'reversed'
    return delay({ ok: true })
  },
  saveCoffeeSettings: (_t: string, input: { daily_budget: number }) => {
    coffeeDailyBudget = input.daily_budget
    return delay({ daily_budget: coffeeDailyBudget })
  },
  // Demo: statement on the 4th, due on the 1st (so, three days from "today" = 28 Nov).
  getCreditCardBills: (): Promise<CreditCardBills> => {
    const card = accounts.find(a => a.account_id === 'acc_cc_bca')
    const configured = !!card && Number(card.statement_day) > 0
    const bill: CreditCardBill = {
      account_id: 'acc_cc_bca', account_name: 'Kartu BCA', institution: 'BCA', configured,
      statement_day: Number(card?.statement_day) || 0, due_day: Number(card?.due_day) || 0, opening_balance: 0,
      last_statement_date: configured ? '2026-11-04' : null, next_statement_date: configured ? '2026-12-04' : null,
      due_date: configured ? '2026-12-01' : null, days_to_due: configured ? 3 : null,
      status: configured ? 'due_soon' : 'unconfigured',
      statement_amount: configured ? 1850000 : 0, paid_since_statement: configured ? 500000 : 0,
      remaining_statement: configured ? 1350000 : 0, running_amount: 450000,
      total_outstanding: configured ? 1800000 : 450000,
      cycle_start_date: configured ? '2026-11-05' : null,
      cycle_charges: configured ? 450000 : 0,
      paid_early: 0,
      prior_credit: 0,
      overpaid_amount: 0
    }
    const cards = card?.is_active && card.account_type === 'credit_card' ? [bill] : []
    for (const demo of accounts) {
      if (demo === card || !demo.is_active || demo.account_type !== 'credit_card') continue
      const statementDay = Number(demo.statement_day) || 0
      cards.push({
        account_id: demo.account_id, account_name: demo.account_name, institution: demo.institution ?? '',
        configured: statementDay > 0, statement_day: statementDay, due_day: Number(demo.due_day) || 0, opening_balance: 0,
        last_statement_date: null, next_statement_date: null, due_date: null, days_to_due: null,
        status: statementDay > 0 ? 'paid' : 'unconfigured', statement_amount: 0, paid_since_statement: 0, remaining_statement: 0,
        running_amount: 0, total_outstanding: 0
      })
    }
    const first = cards[0]
    return delay({
      today: '2026-11-28', has_cards: cards.length > 0, cards,
      totals: {
        remaining_statement: first?.remaining_statement ?? 0,
        running_amount: first?.running_amount ?? 0,
        total_outstanding: first?.total_outstanding ?? 0
      }
    })
  },
  getCoffeeStats: (_t: string, f: { month?: string } = {}): Promise<CoffeeStats> => {
    const today = '2026-11-28'
    const month = f.month || periodForDate(today, periodConfig)
    const range = periodRange(month, periodConfig)
    const isCurrent = month === periodForDate(today, periodConfig)
    const to = isCurrent ? today : range.to
    const isCoffee = (t: Transaction) => t.status === 'confirmed' && t.type === 'expense' && /\b(kopi|coffee|latte|americano)\b/i.test(`${t.description} ${t.merchant_name ?? ''}`)
    const mine = txns.filter(t => t.date >= range.from && t.date <= to && isCoffee(t))
    const brief = (t: Transaction): CoffeePurchase => ({
      transaction_id: t.transaction_id, date: t.date, amount: t.amount, description: t.description ?? '',
      merchant_name: t.merchant_name ?? '', category_name: t.category_name ?? ''
    })
    const total = mine.reduce((s, t) => s + t.amount, 0)
    const dayTotals: Record<string, number> = {}
    const dayCounts: Record<string, number> = {}
    mine.forEach(t => {
      dayTotals[t.date] = (dayTotals[t.date] || 0) + t.amount
      dayCounts[t.date] = (dayCounts[t.date] || 0) + 1
    })
    const daysCounted = Math.max(1, Math.round((Date.parse(to) - Date.parse(range.from)) / 86400000) + 1)
    const places: Record<string, { name: string; count: number; amount: number }> = {}
    mine.forEach(t => {
      const name = (t.merchant_name ?? '').trim()
      if (!name) return
      const p = places[name.toLowerCase()] ??= { name, count: 0, amount: 0 }
      p.count += 1
      p.amount += t.amount
    })
    const sorted = [...mine].sort((a, b) => (a.date < b.date ? 1 : -1))
    const biggest = mine.reduce<Transaction | null>((best, t) => (!best || t.amount > best.amount ? t : best), null)
    return delay({
      month, month_label: month, period_mode: periodConfig.mode, payday_day: periodConfig.payday_day,
      period_from: range.from, period_to: range.to, counted_to: to, is_month_to_date: isCurrent,
      days_counted: daysCounted, days_in_month: range.days,
      total, count: mine.length, average: mine.length ? Math.round(total / mine.length) : 0,
      coffee_days: Object.keys(dayTotals).length, daily_average: Math.round(total / daysCounted), share_pct: 4,
      daily_budget: coffeeDailyBudget,
      today: isCurrent ? { date: today, total: dayTotals[today] || 0, count: dayCounts[today] || 0 } : null,
      over_budget_days: coffeeDailyBudget > 0 ? Object.values(dayTotals).filter(a => a > coffeeDailyBudget).length : 0,
      previous: { month: '2026-10', total: 150000, count: 8, change_pct: total > 0 ? Math.round(((total - 150000) / 150000) * 100) : null },
      biggest: biggest ? brief(biggest) : null,
      favorite: mine.length > 1 ? { kind: 'menu' as const, name: 'Kopi susu', count: 2 } : null,
      places: Object.values(places).sort((a, b) => b.count - a.count).slice(0, 5),
      daily: Array.from({ length: daysCounted }, (_, i) => {
        const date = shiftDateYmd(range.from, i)
        return { date, amount: dayTotals[date] || 0, count: dayCounts[date] || 0 }
      }),
      recent: sorted.slice(0, 5).map(brief)
    }, 400)
  },
  listDebts: (): Promise<DebtsView> => {
    const open = debts.filter(d => d.status === 'open' || d.status === 'partial')
    const totalReceivable = open.filter(d => d.debt_type === 'receivable').reduce((s, d) => s + d.remaining_amount, 0)
    const totalPayable = open.filter(d => d.debt_type === 'payable').reduce((s, d) => s + d.remaining_amount, 0)
    return delay({
      items: debts.map(d => ({ ...d, payments: [...d.payments] })),
      summary: {
        total_receivable_open: totalReceivable,
        total_payable_open: totalPayable,
        net_position: totalReceivable - totalPayable,
        open_receivable_count: open.filter(d => d.debt_type === 'receivable').length,
        open_payable_count: open.filter(d => d.debt_type === 'payable').length,
        overdue_count: 0
      }
    })
  },
  createDebt: (_t: string, input: DebtInput): Promise<DebtRecord> => {
    const now = new Date().toISOString()
    const created: DebtRecord = {
      debt_id: `dbt_${Date.now()}`,
      debt_type: input.debt_type,
      counterparty: input.counterparty,
      description: input.description || (input.debt_type === 'receivable' ? `Piutang ${input.counterparty}` : `Utang ke ${input.counterparty}`),
      principal_amount: input.principal_amount,
      paid_amount: 0,
      remaining_amount: input.principal_amount,
      due_date: input.due_date || '',
      status: 'open',
      notes: input.notes || '',
      created_at: now,
      updated_at: now,
      payments: []
    }
    debts = [created, ...debts]
    return delay({ ...created })
  },
  recordDebtPayment: (_t: string, input: DebtPaymentInput) => {
    const target = debts.find(d => d.debt_id === input.debt_id)
    if (!target) return Promise.reject(new Error('NOT_FOUND: Catatan tidak ditemukan.'))
    if (input.amount > target.remaining_amount) return Promise.reject(new Error('VALIDATION_FAILED: Nominal melebihi sisa tagihan.'))
    const now = new Date().toISOString()
    const payment: DebtPayment = {
      payment_id: `dpm_${Date.now()}`,
      debt_id: target.debt_id,
      date: input.date || '2026-11-28',
      amount: input.amount,
      notes: input.notes || '',
      status: 'confirmed',
      created_at: now
    }
    target.paid_amount += input.amount
    target.remaining_amount -= input.amount
    target.status = target.remaining_amount === 0 ? 'settled' : 'partial'
    target.updated_at = now
    target.payments = [payment, ...target.payments]
    return delay({ debt: { ...target, payments: [...target.payments] }, payment })
  },
  cancelDebt: (_t: string, debtId: string, reason = ''): Promise<DebtRecord> => {
    const target = debts.find(d => d.debt_id === debtId)
    if (!target) return Promise.reject(new Error('NOT_FOUND: Catatan tidak ditemukan.'))
    target.status = 'cancelled'
    if (reason) target.notes = target.notes ? `${target.notes} | Batal: ${reason}` : `Batal: ${reason}`
    target.updated_at = new Date().toISOString()
    return delay({ ...target, payments: [...target.payments] })
  }
}
