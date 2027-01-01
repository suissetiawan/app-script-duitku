import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Toaster } from '@/components/ui/sonner'
import { AppHeader, type View } from '@/components/AppHeader'
import { BottomNav } from '@/components/BottomNav'
import { AccountCard } from '@/components/AccountCard'
import { CategoryCard } from '@/components/BreakdownCards'
import { CoffeeCornerCard } from '@/components/CoffeeCornerCard'
import { CreditCardBillCard, useCreditCardBills } from '@/components/CreditCardBillCard'
import { DailyTrendCard } from '@/components/DailyTrendCard'
import { HomeCarousel } from '@/components/HomeCarousel'
import { DebtDialog } from '@/components/DebtDialog'
import { DebtsPage } from '@/components/DebtsPage'
import { KpiCards } from '@/components/KpiCards'
import { MonthPicker } from '@/components/MonthPicker'
import { PageHeading } from '@/components/PageHeading'
import { PaceCard } from '@/components/PaceCard'
import { PullToRefresh } from '@/components/PullToRefresh'
import { ReportsPage } from '@/components/ReportsPage'
import { TodayCard } from '@/components/TodayCard'
import { LoadError } from '@/components/LoadError'
import { LoginScreen } from '@/components/LoginScreen'
import { SettingsPage, type SettingsSection } from '@/components/SettingsPage'
import { TransactionDialog } from '@/components/TransactionDialog'
import { RecentTransactionsCard, TransactionsCard, type FilterOption, type TypeFilter } from '@/components/TransactionsCard'
import { api, AuthError, humanMessage, isMockMode, session } from '@/lib/api'
import { formatFriendlyGreeting, periodForDate } from '@/lib/format'
import { pageCache } from '@/lib/pageCache'
import { useTheme } from '@/lib/theme'
import { usePageData } from '@/lib/usePageData'
import { cn } from '@/lib/utils'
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
  // "Today" does not depend on the selected month, so keep it across month switches.
  const [today, setToday] = useState<TodaySnapshot>()
  const scrollRef = useRef<HTMLDivElement>(null)
  const viewRefreshRef = useRef<(() => Promise<void>) | null>(null)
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
    setToday(undefined)
    pageCache.clear('overview', 'report', 'review', 'debts', 'settings')
    setLoginNotice(notice)
  }, [])

  const handleError = useCallback((err: unknown, prefix: string) => {
    if (err instanceof AuthError) logout(humanMessage(err))
    else toast.error(prefix, { description: humanMessage(err) })
  }, [logout])

  // No month chosen = the running period, which the server knows. Never copied into `month`,
  // because that would load the same page twice.
  const showsOverview = view === 'overview' || view === 'transactions'
  const overviewPage = usePageData<Overview>({
    key: `overview:${month ?? 'current'}`,
    fetch: force => api.overview(token!, month ?? undefined, force),
    enabled: !!token && showsOverview,
    onError: err => handleError(err, 'Gagal memuat data')
  })
  const { data: overview, loading, reload: reloadOverview } = overviewPage
  useEffect(() => {
    if (!overview) return
    if (overview.today) setToday(overview.today)
    const p = overview.period
    if (p) setPeriodConfig(c => (c.mode === p.mode && c.payday_day === p.payday_day ? c : { mode: p.mode, payday_day: p.payday_day }))
  }, [overview])

  /** The save is already confirmed, so its dialog closes while the numbers catch up. */
  const refreshAfterSave = () => {
    void reloadOverview(err => handleError(err, 'Sudah tersimpan, tapi angka terbaru gagal dimuat'))
  }

  const cardBills = useCreditCardBills(token, view === 'overview', overview, handleError)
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
    refreshAfterSave()
  }

  const canRecord = (overview?.accounts?.length ?? 0) > 0
  const editTransaction = canRecord ? (t: Transaction) => setTxnDialog({ open: true, editing: t }) : undefined

  /** Opens the Transaksi page showing only what was tapped. */
  function openTransactions(only: { category?: FilterOption; account?: FilterOption } = {}) {
    setFilter('all')
    setSearch('')
    setCatFilter(only.category ?? null)
    setAccFilter(only.account ?? null)
    openView('transactions')
  }

  const periodActions = (
    <div className="flex items-center gap-3">
      <MonthPicker
        value={month ?? overview?.month ?? periodForDate(new Date(), periodConfig)}
        onChange={m => { setMonth(m === periodForDate(new Date(), periodConfig) ? null : m); setCatFilter(null); setAccFilter(null) }}
        period={periodConfig}
        compactOnMobile
      />
      {canRecord && (
        <Button size="lg" onClick={() => setTxnDialog({ open: true, editing: null })} className="hidden px-4 sm:inline-flex sm:h-10 sm:px-4">
          <Plus />
          Catat transaksi
        </Button>
      )}
    </div>
  )

  async function saveDebt(input: DebtInput) {
    if (!token) return
    await api.createDebt(token, input)
    toast.success(input.debt_type === 'receivable' ? 'Piutang tercatat ✨' : 'Utang tercatat ✨')
    void viewRefreshRef.current?.()
  }

  async function reverse(t: Transaction, reason: string) {
    if (!token) return
    try {
      await api.reverse(token, t.transaction_id, reason)
      toast.success('Transaksi dibatalkan')
      refreshAfterSave()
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
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-background sm:static sm:block sm:min-h-svh sm:overflow-x-clip sm:overflow-y-visible">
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
          onRefresh={() => (showsOverview ? reloadOverview() : (viewRefreshRef.current?.() ?? Promise.resolve()))}
        />
        <main className="mx-auto max-w-7xl space-y-4 px-4 py-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] sm:space-y-5 sm:px-6 sm:py-8 sm:pb-12">
        {view === 'debts' ? (
          <DebtsPage
            token={token}
            refreshRef={viewRefreshRef}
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
              pageCache.clear('overview', 'report', 'review')
              setMonth(null)
            }}
            onError={handleError}
          />
        ) : overviewPage.failed ? (
          <LoadError onRetry={() => void reloadOverview()} />
        ) : (
          <div aria-busy={overviewPage.updating} className={cn('space-y-4 transition-opacity sm:space-y-5', overviewPage.updating && 'opacity-60')}>
            {view === 'transactions' ? (
              <>
                <PageHeading title="Transaksi" action={periodActions} />
                <TransactionsCard
                  items={items}
                  loading={loading && !items}
                  periodKey={month ?? 'current'}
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
                  onEdit={editTransaction}
                  onReverse={reverse}
                />
              </>
            ) : (
              <>
                <HomeGreeting action={periodActions} />
                <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
                  <Card className="grid grid-cols-2 gap-0 divide-x">
                    <TodayCard data={today} loading={loading} />
                    <PaceCard
                      period={overview?.period}
                      progress={overview?.period_progress}
                      budgets={summary?.budget_progress}
                      totalExpense={summary?.summary.total_expense ?? 0}
                      loading={loading}
                    />
                  </Card>
                  <KpiCards summary={summary?.summary} loading={loading && !summary} />
                </div>
                <HomeCarousel label="Sorotan">
                  <CoffeeCornerCard
                    token={token}
                    month={overview?.month ?? null}
                    data={overview?.coffee}
                    refreshKey={overview?.generated_at}
                    onBudgetSaved={refreshAfterSave}
                    periodConfig={periodConfig}
                    onError={handleError}
                  />
                  {cardBills && (cardBills.has_cards || overview?.accounts?.some(a => a.card_style && ['bank', 'ewallet'].includes(a.account_type))) && (
                    <CreditCardBillCard
                      accounts={overview?.accounts}
                      bills={cardBills}
                      onSetup={() => openView('settings')}
                      onTransactions={(id, name) => openTransactions({ account: { id, name } })}
                    />
                  )}
                  <AccountCard
                    budgets={summary?.account_budgets?.accounts}
                    amounts={summary?.expense_by_account}
                    loading={loading && !summary}
                    onAllocate={() => openView('settings', 'budgets')}
                    onTransactions={(id, name) => openTransactions({ account: { id, name } })}
                  />
                </HomeCarousel>
                <div className="grid gap-4 sm:gap-5 lg:grid-cols-2">
                  <CategoryCard
                    data={summary?.expense_by_category}
                    budgets={summary?.budget_progress}
                    total={summary?.summary.total_expense ?? 0}
                    loading={loading && !summary}
                    onSelect={(id, name) => openTransactions({ category: { id, name } })}
                    onBudget={() => openView('settings', 'budgets')}
                  />
                  <DailyTrendCard data={overview?.daily_trend} loading={loading && !overview} />
                </div>
                <RecentTransactionsCard
                  items={overview?.transactions.items}
                  loading={loading && !overview}
                  onViewAll={() => openTransactions()}
                  onEdit={editTransaction}
                  onReverse={reverse}
                />
              </>
            )}
          </div>
        )}
        </main>
      </div>
      {((showsOverview && canRecord) || view === 'debts') && (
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

  return <PageHeading title={greeting.title} subtitle={greeting.message} action={action} />
}

/** Login screen also honours the saved theme. */
function ThemeApplier() {
  useTheme()
  return null
}
