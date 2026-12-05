import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Toaster } from '@/components/ui/sonner'
import { AppHeader, type View } from '@/components/AppHeader'
import { BottomNav } from '@/components/BottomNav'
import { AccountCard, BudgetCard, CategoryCard } from '@/components/BreakdownCards'
import { KpiCards } from '@/components/KpiCards'
import { ReportsPage } from '@/components/ReportsPage'
import { TodayCard } from '@/components/TodayCard'
import { LoginScreen } from '@/components/LoginScreen'
import { SettingsPage } from '@/components/SettingsPage'
import { TransactionsCard, type TypeFilter } from '@/components/TransactionsCard'
import { api, AuthError, humanMessage, isMockMode, session } from '@/lib/api'
import { periodForDate } from '@/lib/format'
import { useTheme } from '@/lib/theme'
import type { AppInfo, Overview, PeriodConfig, TodaySnapshot, Transaction } from '@/lib/types'

export default function App() {
  const [env, setEnv] = useState<AppInfo['env']>('production')
  // Local preview only (npm run dev, not Apps Script): ?demo skips login with mock data.
  const [token, setToken] = useState<string | null>(() =>
    session.get() ?? (isMockMode() && new URLSearchParams(location.search).has('demo') ? 'mock.token' : null))
  const [loginNotice, setLoginNotice] = useState<string | null>(null)
  const [view, setView] = useState<View>('overview')
  const { theme, setTheme } = useTheme()
  const [periodConfig, setPeriodConfig] = useState<PeriodConfig>({ mode: 'monthly', payday_day: 25 })
  const [month, setMonth] = useState<string | null>(null)
  const [filter, setFilter] = useState<TypeFilter>('all')
  const [overview, setOverview] = useState<Overview>()
  const [loading, setLoading] = useState(false)
  // "Today" does not depend on the selected month, so keep it across month switches.
  const [today, setToday] = useState<TodaySnapshot>()
  // In-memory only (never localStorage): month → last overview. Lets month/tab
  // switches render instantly while a fresh copy loads in the background.
  const cacheRef = useRef(new Map<string, Overview>())
  const monthRef = useRef(month)
  useEffect(() => { monthRef.current = month }, [month])

  useEffect(() => {
    api.appInfo().then(info => {
      setEnv(info.env)
      document.title = info.env === 'staging' ? '[Staging] Numi' : 'Numi'
    }).catch(() => { /* title stays default */ })
  }, [])

  const logout = useCallback((notice: string | null = null) => {
    session.clear()
    setToken(null)
    setMonth(null)
    setOverview(undefined)
    setToday(undefined)
    cacheRef.current.clear()
    setLoginNotice(notice)
  }, [])

  const handleError = useCallback((err: unknown, prefix: string) => {
    if (err instanceof AuthError) logout(humanMessage(err))
    else toast.error(prefix, { description: humanMessage(err) })
  }, [logout])

  /** Stale-while-revalidate: show the cached month at once, then refresh it. */
  const loadOverview = useCallback(async (fresh = false) => {
    if (!token) return
    const target = month
    setOverview(target ? cacheRef.current.get(target) : undefined) // undefined → skeleton, never another month's numbers
    setLoading(true)
    try {
      const data = await api.overview(token, target ?? undefined, fresh)
      cacheRef.current.set(data.month, data)
      if (data.today) setToday(data.today)
      if (data.period) setPeriodConfig({ mode: data.period.mode, payday_day: data.period.payday_day })
      if (monthRef.current === target) {
        if (!target) setMonth(data.month)
        setOverview(data)
      }
    } catch (err) {
      handleError(err, 'Gagal memuat data')
    } finally {
      if (monthRef.current === target) setLoading(false)
    }
  }, [token, month, handleError])

  useEffect(() => { if (view === 'overview') loadOverview() }, [loadOverview, view])

  const summary = overview?.summary
  const items = useMemo(() => {
    const all = overview?.transactions.items
    return all && filter !== 'all' ? all.filter(t => t.type === filter) : all
  }, [overview, filter])

  async function reverse(t: Transaction, reason: string) {
    if (!token) return
    try {
      await api.reverse(token, t.transaction_id, reason)
      toast.success('Transaksi dibatalkan')
      await loadOverview()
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
        month={month ?? periodForDate(new Date(), periodConfig)}
        onMonthChange={setMonth}
        period={periodConfig}
        onRefresh={() => loadOverview(true)}
        refreshing={loading}
        onLogout={() => logout('Sampai jumpa! Kamu sudah keluar 👋')}
      />
      <main className="mx-auto max-w-6xl space-y-4 px-4 py-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] sm:space-y-6 sm:px-6 sm:py-6 sm:pb-6">
        {view === 'reports' ? (
          <ReportsPage token={token} periodConfig={periodConfig} onError={handleError} />
        ) : view === 'settings' ? (
          <SettingsPage
            token={token}
            onTokenChange={t => { session.set(t); setToken(t) }}
            theme={theme}
            onThemeChange={setTheme}
            onPeriodSaved={next => {
              setPeriodConfig(next)
              cacheRef.current.clear()
              setMonth(periodForDate(new Date(), next))
            }}
            onError={handleError}
          />
        ) : (
          <>
            <TodayCard data={today} loading={loading} />
            <KpiCards summary={summary?.summary} loading={loading && !summary} />
            <div className="grid gap-4 sm:gap-6 md:grid-cols-2 xl:grid-cols-3">
              <CategoryCard data={summary?.expense_by_category} total={summary?.summary.total_expense ?? 0} loading={loading && !summary} />
              <AccountCard data={summary?.expense_by_account} loading={loading && !summary} />
              <BudgetCard data={summary?.budget_progress} loading={loading && !summary} />
            </div>
            <TransactionsCard
              items={items}
              loading={loading && !items}
              filter={filter}
              onFilterChange={setFilter}
              onReverse={reverse}
            />
          </>
        )}
      </main>
      <BottomNav view={view} onViewChange={setView} />
      <Toaster position="top-center" theme={theme} />
    </div>
  )
}

/** Login screen also honours the saved theme. */
function ThemeApplier() {
  useTheme()
  return null
}
