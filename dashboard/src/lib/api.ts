import type {
  Account, AppInfo, CoffeeStats, CreditCardBills, DebtInput, DebtPayment, DebtPaymentInput, DebtRecord, DebtsView,
  MonthlyReview, Overview, PeriodConfig, Report, ReportPeriod,
  Budget, Category, NotificationSettings, Settings, Transaction, TransactionInput
} from './types'
import { mockApi } from './mock'

/**
 * Dashboard RPC client. Calls Cloudflare Pages Function (`POST /api/rpc`),
 * which signs the request and forwards it to Apps Script `doPost`.
 * In local Vite dev (`npm run dev`), falls back to synthetic mock data unless
 * VITE_API_TRANSPORT=http is set.
 */
export class AuthError extends Error {}

export const isMockMode = () => import.meta.env.DEV && import.meta.env.VITE_API_TRANSPORT !== 'http'

/** Removes the "CODE: " prefix the server puts on error messages. */
export function humanMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return msg.replace(/^[A-Z_]+:\s*/, '') || 'Terjadi kesalahan.'
}

async function callHttp<T>(fn: string, args: unknown[]): Promise<T> {
  const res = await fetch('/api/rpc', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fn, args })
  })
  let body: { ok?: boolean; data?: T; error?: { code?: string; message?: string } } = {}
  try {
    body = await res.json()
  } catch {
    throw new Error(`Server mengembalikan respons tidak valid (HTTP ${res.status}).`)
  }
  if (!res.ok || !body.ok) {
    const msg = body.error?.message || `HTTP ${res.status}`
    throw /UNAUTHORIZED|LOGIN_NOT_CONFIGURED/.test(msg) ? new AuthError(msg) : new Error(msg)
  }
  return body.data as T
}

function call<T>(fn: string, ...args: unknown[]): Promise<T> {
  if (isMockMode()) {
    return (mockApi as unknown as Record<string, (...a: unknown[]) => Promise<T>>)[fn](...args)
  }
  return callHttp<T>(fn, args)
}

const TOKEN_KEY = 'suis_dashboard_token'

export const session = {
  get(): string | null {
    try { return localStorage.getItem(TOKEN_KEY) } catch { return null }
  },
  set(token: string) {
    try { localStorage.setItem(TOKEN_KEY, token) } catch { /* storage blocked: memory only */ }
  },
  clear() {
    try { localStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
  }
}

export const api = {
  appInfo: () => call<AppInfo>('getAppInfo'),
  login: (pin: string) => call<{ token: string; expires_at: string }>('dashboardLogin', pin),
  changePin: (token: string, currentPin: string, newPin: string) =>
    call<{ token: string; expires_at: string }>('dashboardChangePin', token, currentPin, newPin),
  settings: (token: string) => call<Settings>('getSettings', token),
  saveAccount: (token: string, input: Partial<Account>) => call<Account>('saveAccount', token, input),
  saveCategory: (token: string, input: Partial<Category>) => call<Category>('saveCategory', token, input),
  budgets: (token: string, month: string) => call<Budget[]>('listBudgetSettings', token, month),
  saveNotifications: (token: string, input: NotificationSettings) =>
    call<{ settings: NotificationSettings; schedule: { scheduled: boolean; time?: string; monthly?: { scheduled: boolean; day?: number; time?: string } } }>('saveNotificationSettings', token, input),
  savePeriod: (token: string, input: PeriodConfig) =>
    call<PeriodConfig>('savePeriodSettings', token, input),
  sendTestReport: (token: string) => call<{ sent: boolean; date: string }>('sendTestReport', token),
  sendTestMonthlyReport: (token: string) =>
    call<{ sent: boolean; month: string; ai_error: string | null }>('sendTestMonthlyReport', token),
  report: (token: string, period: ReportPeriod, month?: string) =>
    call<Report>('getReport', token, { period, month }),
  /** savedOnly: return the saved review (or null) without calling Gemini. */
  monthlyReview: (token: string, month: string, opts: { fresh?: boolean; savedOnly?: boolean } = {}) =>
    call<MonthlyReview>('getMonthlyReview', token, { month, fresh: Boolean(opts.fresh), saved_only: Boolean(opts.savedOnly) }),
  saveBudget: (token: string, month: string, categoryId: string, amount: number) =>
    call<Budget>('saveBudgetSetting', token, { month, category_id: categoryId, planned_amount: amount }),
  overview: (token: string, month?: string, fresh = false) =>
    call<Overview>('getOverview', token, { ...(month ? { month } : {}), fresh }),
  createTransaction: (token: string, input: TransactionInput) =>
    call<{ transaction: Transaction; alerts?: string[] }>('createTransaction', token, input),
  updateTransaction: (token: string, input: TransactionInput & { transaction_id: string }) =>
    call<Transaction>('updateTransaction', token, input),
  reverse: (token: string, transactionId: string, reason: string) =>
    call<unknown>('reverseTransaction', token, transactionId, reason),
  coffee: (token: string, month?: string) =>
    call<CoffeeStats>('getCoffeeStats', token, month ? { month } : {}),
  saveCoffeeSettings: (token: string, input: { daily_budget: number }) =>
    call<{ daily_budget: number }>('saveCoffeeSettings', token, input),
  creditCards: (token: string) => call<CreditCardBills>('getCreditCardBills', token),
  debts: (token: string) => call<DebtsView>('listDebts', token),
  createDebt: (token: string, input: DebtInput) => call<DebtRecord>('createDebt', token, input),
  recordDebtPayment: (token: string, input: DebtPaymentInput) =>
    call<{ debt: DebtRecord; payment: DebtPayment }>('recordDebtPayment', token, input),
  cancelDebt: (token: string, debtId: string, reason = '') =>
    call<DebtRecord>('cancelDebt', token, debtId, reason)
}
