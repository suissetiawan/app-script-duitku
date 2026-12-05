import type { Account, AppInfo, MonthlyReview, Overview, PeriodConfig, Report, ReportPeriod, Budget, Category, DashboardSummary, NotificationSettings, Settings, TransactionPage } from './types'
import { mockApi } from './mock'

/**
 * Thin promise wrapper around google.script.run. Outside Apps Script
 * (npm run dev) it falls back to synthetic mock data.
 */
type Runner = Record<string, (...args: unknown[]) => void> & {
  withSuccessHandler(fn: (v: unknown) => void): Runner
  withFailureHandler(fn: (e: Error) => void): Runner
}
declare global {
  interface Window {
    google?: { script?: { run?: Runner } }
  }
}

export class AuthError extends Error {}

export const isAppsScript = () => Boolean(window.google?.script?.run)

/** Removes the "CODE: " prefix the server puts on error messages. */
export function humanMessage(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? '')
  return msg.replace(/^[A-Z_]+:\s*/, '') || 'Terjadi kesalahan.'
}

function call<T>(fn: string, ...args: unknown[]): Promise<T> {
  if (!isAppsScript()) {
    return (mockApi as unknown as Record<string, (...a: unknown[]) => Promise<T>>)[fn](...args)
  }
  return new Promise<T>((resolve, reject) => {
    window.google!.script!.run!
      .withSuccessHandler(v => resolve(v as T))
      .withFailureHandler(e => {
        const msg = e?.message || String(e)
        reject(/UNAUTHORIZED|LOGIN_NOT_CONFIGURED/.test(msg) ? new AuthError(msg) : new Error(msg))
      })[fn](...args)
  })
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
  summary: (token: string, month: string) => call<DashboardSummary>('getDashboardSummary', token, { month }),
  transactions: (token: string, month: string, type?: string) =>
    call<TransactionPage>('listTransactions', token, {
      from_date: `${month}-01`,
      to_date: `${month}-31`,
      ...(type ? { type } : {})
    }, { page: 1, pageSize: 200 }),
  reverse: (token: string, transactionId: string, reason: string) =>
    call<unknown>('reverseTransaction', token, transactionId, reason)
}
