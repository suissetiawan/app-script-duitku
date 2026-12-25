import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Toaster } from '@/components/ui/sonner'
import { AppHeader, type View } from '@/components/AppHeader'
import { BottomNav } from '@/components/BottomNav'
import { AccountCard } from '@/components/AccountCard'
import { BudgetCard, CategoryCard } from '@/components/BreakdownCards'
import { CoffeeCornerCard } from '@/components/CoffeeCornerCard'
import { CreditCardBillCard, useCreditCardBills } from '@/components/CreditCardBillCard'
import { DailyTrendCard } from '@/components/DailyTrendCard'
import { HomeCarousel } from '@/components/HomeCarousel'
import { DebtDialog } from '@/components/DebtDialog'
import { DebtsPage } from '@/components/DebtsPage'
import { KpiCards } from '@/components/KpiCards'
import { MonthPicker } from '@/components/MonthPicker'
import { PaceCard } from '@/components/PaceCard'
import { PullToRefresh } from '@/components/PullToRefresh'
import { ReportsPage } from '@/components/ReportsPage'
import { TodayCard } from '@/components/TodayCard'
import { LoginScreen } from '@/components/LoginScreen'
import { SettingsPage, type SettingsSection } from '@/components/SettingsPage'
import { TransactionDialog } from '@/components/TransactionDialog'
import { TransactionsCard, type TypeFilter } from '@/components/TransactionsCard'
import { api, AuthError, humanMessage, isMockMode, session } from '@/lib/api'
import { formatFriendlyGreeting, periodForDate } from '@/lib/format'
import { useTheme } from '@/lib/theme'
import type { AppInfo, DebtInput, Overview, PeriodConfig, TodaySnapshot, Transaction, TransactionInput } from '@/lib/types'

export default function App() {
  const [env, setEnv] = useState<AppInfo['env']>('production')
  // Local preview only (npm run dev, not Apps Script): ?demo skips login with mock data.
  const [token, setToken] = useState<string | null>(() =>
    session.get() ?? (isMockMode() && new URLSearchParams(location.search).has('demo') ? 'mock.token' : null))
  const [loginNotice, setLoginNotice] = useState<string | null>(null)
  const [view, setView] = useState<View>('overview')
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('accounts')
  const openView = (next: View, section: SettingsSection = 'accounts') => {
    setSettingsSection(section)
    setView(next)
  }
  const { theme, setTheme } = useTheme()
  const [periodConfig, setPeriodConfig] = useState<PeriodConfig>({ mode: 'monthly', payday_day: 25 })
  const [month, setMonth] = useState<string | null>(null)
  const [filter, setFilter] = useState<TypeFilter>('all')
  const [search, setSearch] = useState('')
  const [catFilter, setCatFilter] = useState<{ id: string; name: string } | null>(null)
  const [accFilter, setAccFilter] = useState<{ id: string; name: string } | null>(null)
  const [txnDialog, setTxnDialog] = useState<{ open: boolean; editing: Transaction | null }>({ open: false, editing: null })
  const [debtDialogOpen, setDebtDialogOpen] = useState(false)
  const [debtReloadSignal, setDebtReloadSignal] = useState(0)
  const [overview, setOverview] = useState<Overview>()
  const [loading, setLoading] = useState(false)
  // "Today" does not depend on the selected month, so keep it across month switches.
  const [today, setToday] = useState<TodaySnapshot>()
  // In-memory only (never localStorage): month → last overview. Lets month/tab
  // switches render instantly while a fresh copy loads in the background.
  const cacheRef = useRef(new Map<string, Overview>())
  const monthRef = useRef(month)
  const scrollRef = useRef<HTMLDivElement>(null)
  const viewRefreshRef = useRef<(() => Promise<void>) | null>(null)
  useEffect(() => { monthRef.current = month }, [month])
  useEffect(() => { scrollRef.current?.scrollTo({ top: 0 }) }, [view])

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

  const cardBills = useCreditCardBills(token, view === 'overview', overview?.generated_at, handleError)
  const summary = overview?.summary
  const items = useMemo(() => {
    const all = overview?.transactions.items
    if (!all) return undefined
    const q = search.trim().toLowerCase()
    return all.filter(t => {
      if (filter !== 'all' && t.type !== filter) return false
      if (catFilter && t.category_id !== catFilter.id) return false
      if (accFilter && t.account_id !== accFilter.id && t.to_account_id !== accFilter.id) return false
      if (q) {
        const hay = `${t.description || ''} ${t.merchant_name || ''} ${t.category_name || ''} ${t.account_name || ''} ${t.to_account_name || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [overview, filter, catFilter, accFilter, search])

  // Filter options: only categories/accounts that appear in this period's transactions.
  const filterOptions = useMemo(() => {
    const cats = new Map<string, string>()
    const accs = new Map<string, string>()
    for (const t of overview?.transactions.items ?? []) {
      if (t.category_id && t.category_name) cats.set(t.category_id, t.category_name)
      if (t.account_id && t.account_name) accs.set(t.account_id, t.account_name)
      if (t.to_account_id && t.to_account_name) accs.set(t.to_account_id, t.to_account_name)
    }
    // A filter picked from a card stays visible even if no listed transaction carries it.
    if (catFilter && !cats.has(catFilter.id)) cats.set(catFilter.id, catFilter.name)
    if (accFilter && !accs.has(accFilter.id)) accs.set(accFilter.id, accFilter.name)
    const sorted = (m: Map<string, string>) => [...m].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
    return { categories: sorted(cats), accounts: sorted(accs) }
  }, [overview, catFilter, accFilter])

  async function saveTransaction(input: TransactionInput) {
    if (!token) return
    if (input.transaction_id) {
      await api.updateTransaction(token, input as TransactionInput & { transaction_id: string })
      toast.success('Transaksi diperbarui')
    } else {
      const res = await api.createTransaction(token, input)
      toast.success('Transaksi tercatat')
      if (res.alerts?.length) {
        toast.warning('Batas harian terlewati', { description: res.alerts[0].replace(/\*/g, '') })
      }
    }
    await loadOverview(true)
  }

  const showPace = loading || !!overview?.period_progress

  async function saveDebt(input: DebtInput) {
    if (!token) return
    await api.createDebt(token, input)
    toast.success(input.debt_type === 'receivable' ? 'Piutang tercatat ✨' : 'Utang tercatat ✨')
    setDebtReloadSignal(s => s + 1)
  }

  async function reverse(t: Transaction, reason: string) {
    if (!token) return
    try {
      await api.reverse(token, t.transaction_id, reason)
      toast.success('Transaksi dibatalkan')
      await loadOverview(true)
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
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-muted/40 sm:static sm:block sm:min-h-svh sm:overflow-x-clip sm:overflow-y-visible">
      <AppHeader
        env={env}
        view={view}
        onViewChange={v => openView(v)}
        theme={theme}
        onThemeChange={setTheme}
        onLogout={() => logout('Sampai jumpa! Kamu sudah keluar 👋')}
      />
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain sm:overflow-visible">
        <PullToRefresh
          scrollRef={scrollRef}
          onRefresh={() => (view === 'overview' ? loadOverview(true) : (viewRefreshRef.current?.() ?? Promise.resolve()))}
        />
        <main className="mx-auto max-w-6xl space-y-4 px-4 py-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:space-y-6 sm:px-6 sm:py-6 sm:pb-6">
        {view === 'debts' ? (
          <DebtsPage
            token={token}
            refreshRef={viewRefreshRef}
            reloadSignal={debtReloadSignal}
            onAdd={() => setDebtDialogOpen(true)}
            onError={handleError}
          />
        ) : view === 'reports' ? (
          <ReportsPage token={token} periodConfig={periodConfig} refreshRef={viewRefreshRef} onError={handleError} />
        ) : view === 'settings' ? (
          <SettingsPage
            initialSection={settingsSection}
            token={token}
            onTokenChange={t => { session.set(t); setToken(t) }}
            theme={theme}
            onThemeChange={setTheme}
            refreshRef={viewRefreshRef}
            onPeriodSaved={next => {
              setPeriodConfig(next)
              cacheRef.current.clear()
              setMonth(periodForDate(new Date(), next))
            }}
            onError={handleError}
          />
        ) : (
          <>
            <HomeGreeting
              action={(
                <MonthPicker
                  value={month ?? periodForDate(new Date(), periodConfig)}
                  onChange={m => { setMonth(m); setCatFilter(null); setAccFilter(null) }}
                  period={periodConfig}
                  compactOnMobile
                />
              )}
            />
            {showPace ? (
              <Card className="grid grid-cols-2 divide-x [--card-spacing:--spacing(3.5)] sm:[--card-spacing:--spacing(4)]">
                <div className="min-w-0 md:pr-6">
                  <TodayCard data={today} loading={loading} bare />
                </div>
                <div className="min-w-0 md:pl-6">
                  <PaceCard
                    period={overview?.period}
                    progress={overview?.period_progress}
                    budgets={summary?.budget_progress}
                    totalExpense={summary?.summary.total_expense ?? 0}
                    loading={loading && !overview}
                    bare
                  />
                </div>
              </Card>
            ) : (
              <TodayCard data={today} loading={loading} />
            )}
            <KpiCards summary={summary?.summary} loading={loading && !summary} />
            <HomeCarousel label="Sorotan">
              <CoffeeCornerCard
                token={token}
                month={overview?.month ?? null}
                refreshKey={overview?.generated_at}
                periodConfig={periodConfig}
                onError={handleError}
              />
              {cardBills?.has_cards && <CreditCardBillCard bills={cardBills} onSetup={() => openView('settings')} />}
              <AccountCard
                budgets={summary?.account_budgets?.accounts}
                amounts={summary?.expense_by_account}
                loading={loading && !summary}
                onAllocate={() => openView('settings', 'budgets')}
                selectedId={accFilter?.id}
                onSelect={(id, name) => {
                  const next = accFilter?.id === id ? null : { id, name }
                  setAccFilter(next)
                  // Picked inside the account dialog: bring the filtered list into view.
                  if (next) setTimeout(() => document.getElementById('transactions')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
                }}
              />
              <CategoryCard
                data={summary?.expense_by_category}
                total={summary?.summary.total_expense ?? 0}
                loading={loading && !summary}
                selectedId={catFilter?.id}
                onSelect={(id, name) => {
                  const next = catFilter?.id === id ? null : { id, name }
                  setCatFilter(next)
                  if (next) setTimeout(() => document.getElementById('transactions')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150)
                }}
              />
              <BudgetCard data={summary?.budget_progress} loading={loading && !summary} />
            </HomeCarousel>
            <DailyTrendCard data={overview?.daily_trend} loading={loading && !overview} />
            <div id="transactions" className="scroll-mt-20">
            <TransactionsCard
              items={items}
              loading={loading && !items}
              periodKey={month ?? undefined}
              filter={filter}
              onFilterChange={setFilter}
              search={search}
              onSearchChange={setSearch}
              categories={filterOptions.categories}
              accounts={filterOptions.accounts}
              categoryId={catFilter?.id}
              accountId={accFilter?.id}
              onCategoryChange={setCatFilter}
              onAccountChange={setAccFilter}
              onAdd={overview?.accounts?.length ? () => setTxnDialog({ open: true, editing: null }) : undefined}
              onEdit={overview?.accounts?.length ? (t => setTxnDialog({ open: true, editing: t })) : undefined}
              onReverse={reverse}
            />
            </div>
          </>
        )}
        </main>
      </div>
      {((view === 'overview' && (overview?.accounts?.length ?? 0) > 0) || view === 'debts') && (
        <Button
          onClick={() => (view === 'debts' ? setDebtDialogOpen(true) : setTxnDialog({ open: true, editing: null }))}
          className="fixed right-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 h-12 rounded-full px-5 shadow-lg sm:hidden"
        >
          <Plus />
          Catat
        </Button>
      )}
      <TransactionDialog
        open={txnDialog.open}
        transaction={txnDialog.editing}
        accounts={overview?.accounts ?? []}
        categories={overview?.categories ?? []}
        onOpenChange={open => setTxnDialog(curr => ({ ...curr, open }))}
        onSubmit={saveTransaction}
      />
      <DebtDialog
        open={debtDialogOpen}
        onOpenChange={setDebtDialogOpen}
        onSubmit={saveDebt}
      />
      <BottomNav view={view} onViewChange={v => openView(v)} />
      <Toaster position="top-center" theme={theme} />
    </div>
  )
}

function HomeGreeting({ action }: { action?: ReactNode }) {
  const [greeting, setGreeting] = useState(() => formatFriendlyGreeting())

  useEffect(() => {
    const id = setInterval(() => setGreeting(formatFriendlyGreeting()), 60_000)
    return () => clearInterval(id)
  }, [])

  return (
    <div className="space-y-1 px-0.5">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="truncate font-heading text-lg font-semibold tracking-tight text-foreground sm:text-xl">
            {greeting.title}
          </h1>
          <p className="hidden text-sm text-muted-foreground sm:block">{greeting.message}</p>
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </div>
    </div>
  )
}

/** Login screen also honours the saved theme. */
function ThemeApplier() {
  useTheme()
  return null
}
