import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { AppHeader, type View } from '@/components/AppHeader'
import { BudgetCard, CategoryCard } from '@/components/BreakdownCards'
import { KpiCards } from '@/components/KpiCards'
import { LoginScreen } from '@/components/LoginScreen'
import { SettingsPage } from '@/components/SettingsPage'
import { TransactionsCard, type TypeFilter } from '@/components/TransactionsCard'
import { api, AuthError, humanMessage, isAppsScript, session } from '@/lib/api'
import { toMonthKey } from '@/lib/format'
import { useTheme } from '@/lib/theme'
import type { AppInfo, DashboardSummary, Transaction } from '@/lib/types'

export default function App() {
  const [env, setEnv] = useState<AppInfo['env']>('production')
  // Local preview only (npm run dev, not Apps Script): ?demo skips login with mock data.
  const [token, setToken] = useState<string | null>(() =>
    session.get() ?? (!isAppsScript() && new URLSearchParams(location.search).has('demo') ? 'mock.token' : null))
  const [loginNotice, setLoginNotice] = useState<string | null>(null)
  const [view, setView] = useState<View>('overview')
  const { theme, setTheme } = useTheme()
  const [month, setMonth] = useState(() => toMonthKey(new Date()))
  const [filter, setFilter] = useState<TypeFilter>('all')
  const [summary, setSummary] = useState<DashboardSummary>()
  const [items, setItems] = useState<Transaction[]>()
  const [loadingSummary, setLoadingSummary] = useState(false)
  const [loadingItems, setLoadingItems] = useState(false)

  useEffect(() => {
    api.appInfo().then(info => {
      setEnv(info.env)
      document.title = info.env === 'staging' ? '[Staging] Suis Finance' : 'Suis Finance'
    }).catch(() => { /* title stays default */ })
  }, [])

  const logout = useCallback((notice: string | null = null) => {
    session.clear()
    setToken(null)
    setSummary(undefined)
    setItems(undefined)
    setLoginNotice(notice)
  }, [])

  const handleError = useCallback((err: unknown, prefix: string) => {
    if (err instanceof AuthError) logout(humanMessage(err))
    else toast.error(prefix, { description: humanMessage(err) })
  }, [logout])

  const loadSummary = useCallback(async () => {
    if (!token) return
    setLoadingSummary(true)
    try { setSummary(await api.summary(token, month)) }
    catch (err) { handleError(err, 'Gagal memuat ringkasan') }
    finally { setLoadingSummary(false) }
  }, [token, month, handleError])

  const loadItems = useCallback(async () => {
    if (!token) return
    setLoadingItems(true)
    try {
      const page = await api.transactions(token, month, filter === 'all' ? undefined : filter)
      setItems(page.items)
    } catch (err) { handleError(err, 'Gagal memuat transaksi') }
    finally { setLoadingItems(false) }
  }, [token, month, filter, handleError])

  useEffect(() => { if (view === 'overview') loadSummary() }, [loadSummary, view])
  useEffect(() => { if (view === 'overview') loadItems() }, [loadItems, view])

  async function reverse(t: Transaction, reason: string) {
    if (!token) return
    try {
      await api.reverse(token, t.transaction_id, reason)
      toast.success('Transaksi dibatalkan')
      await Promise.all([loadSummary(), loadItems()])
    } catch (err) {
      handleError(err, 'Gagal membatalkan transaksi')
    }
  }

  if (!token) {
    return (
      <>
        <ThemeApplier />
        <LoginScreen
          env={env}
          notice={loginNotice}
          onLoggedIn={t => { session.set(t); setLoginNotice(null); setToken(t) }}
        />
        <Toaster position="top-center" theme={theme} />
      </>
    )
  }

  return (
    <div className="min-h-svh bg-muted/40">
      <AppHeader
        env={env}
        view={view}
        onViewChange={setView}
        theme={theme}
        onThemeChange={setTheme}
        month={month}
        onMonthChange={setMonth}
        onRefresh={() => { loadSummary(); loadItems() }}
        refreshing={loadingSummary || loadingItems}
        onLogout={() => logout('Anda sudah keluar.')}
      />
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:space-y-6 sm:px-6 sm:py-6">
        {view === 'settings' ? (
          <SettingsPage
            token={token}
            onTokenChange={t => { session.set(t); setToken(t) }}
            theme={theme}
            onThemeChange={setTheme}
            onError={handleError}
          />
        ) : (
          <>
            <KpiCards summary={summary?.summary} loading={loadingSummary && !summary} />
            <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
              <CategoryCard data={summary?.expense_by_category} total={summary?.summary.total_expense ?? 0} loading={loadingSummary && !summary} />
              <BudgetCard data={summary?.budget_progress} loading={loadingSummary && !summary} />
            </div>
            <TransactionsCard
              items={items}
              loading={loadingItems && !items}
              filter={filter}
              onFilterChange={setFilter}
              onReverse={reverse}
            />
          </>
        )}
      </main>
      <Toaster position="top-center" theme={theme} />
    </div>
  )
}

/** Login screen also honours the saved theme. */
function ThemeApplier() {
  useTheme()
  return null
}
