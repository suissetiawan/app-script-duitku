import { useEffect, useState, type MutableRefObject, type ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Empty } from '@/components/BreakdownCards'
import { DetailDialog, OpenableHeader } from '@/components/DetailDialog'
import { LoadError } from '@/components/LoadError'
import { MonthPicker } from '@/components/MonthPicker'
import { PageHeading } from '@/components/PageHeading'
import { ReviewCard } from '@/components/ReviewCard'
import { RupiahText } from '@/components/RupiahText'
import { ShareBar } from '@/components/ShareBar'
import { api } from '@/lib/api'
import { cappedPercent, isCustomPayday, periodForDate, shortDate, shortRange } from '@/lib/format'
import { reportCategories, type ReportCategoryRow } from '@/lib/reportCategories'
import { usePageData } from '@/lib/usePageData'
import { cn } from '@/lib/utils'
import type { AccountAmount, PeriodConfig, Report, ReportPeriod } from '@/lib/types'

interface Props {
  token: string
  periodConfig?: PeriodConfig
  refreshRef?: MutableRefObject<(() => Promise<void>) | null>
  onError: (err: unknown, title: string) => void
}

const PERIODS: { value: ReportPeriod; label: string }[] = [
  { value: 'today', label: 'Hari ini' },
  { value: 'yesterday', label: 'Kemarin' },
  { value: 'week', label: 'Minggu ini' },
  { value: 'month', label: 'Bulanan' }
]

/** Expense change against the previous period. Neutral: a rise is information, not a warning. */
function Change({ pct }: { pct: number }) {
  return <span className="tabular-nums">{pct > 0 ? '▲' : pct < 0 ? '▼' : '='}{Math.abs(pct)}%</span>
}

const COMPACT_ROWS = 5

/** Spending per category. The bar is always the daily limit or budget used, as on Ringkasan. */
function ReportCategories({ report }: { report: Report }) {
  const [open, setOpen] = useState(false)
  const rows = reportCategories(report)
  const month = report.kind === 'month' ? report : null
  const bar = (r: ReportCategoryRow) => r.limit > 0 && (
    <Progress
      value={Math.min(100, r.usedPct)}
      aria-label={`${r.name}: ${r.usedPct}% ${month ? 'anggaran' : 'batas harian'} terpakai`}
      className={cn(r.over && '[&_[data-slot=progress-indicator]]:bg-destructive')}
    />
  )
  const left = (r: ReportCategoryRow) => (
    <span className={r.over ? 'text-destructive' : 'text-muted-foreground'}>{r.over ? 'lebih' : 'sisa'} <RupiahText amount={Math.abs(r.limit - r.amount)} /></span>
  )

  return (
    <Card>
      <OpenableHeader title="Kategori" onOpen={month && rows.length ? () => setOpen(true) : undefined} />
      <CardContent>
        {!rows.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <ul className="space-y-4">
            {(month ? rows.slice(0, COMPACT_ROWS) : rows).map(r => (
              <li key={r.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="truncate text-sm">{r.name}</span>
                  <span className="shrink-0 text-xs tabular-nums">
                    <RupiahText amount={r.amount} className="text-sm" />
                    {r.limit > 0 ? <> · {left(r)}</> : report.kind === 'period' && <span className="text-muted-foreground"> · {r.sharePct}%</span>}
                  </span>
                </div>
                {bar(r)}
              </li>
            ))}
          </ul>
        )}
        {month && month.over_limit_days.length > 0 && (
          <p className="mt-4 text-xs text-destructive">
            Lewat batas harian: {month.over_limit_days.map(o => `${o.category_name} ${o.days} hari`).join(', ')}
          </p>
        )}
      </CardContent>
      {month && (
        <DetailDialog open={open} onOpenChange={setOpen} title="Kategori" info="Persen di samping nominal adalah porsi dari total pengeluaran. Panah membandingkannya dengan periode sebelumnya. Bar menunjukkan anggaran yang terpakai.">
          <ul className="space-y-5">
            {rows.map(r => (
              <li key={r.id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 tabular-nums">
                    <RupiahText amount={r.amount} />
                    <span className="text-muted-foreground"> · {r.sharePct}%{r.changePct !== null && <> <Change pct={r.changePct} /></>}</span>
                  </span>
                </div>
                {bar(r)}
                {r.limit > 0 && (
                  <p className="text-xs text-muted-foreground tabular-nums">{cappedPercent(r.usedPct)} dari <RupiahText amount={r.limit} /> · {left(r)}</p>
                )}
              </li>
            ))}
          </ul>
        </DetailDialog>
      )}
    </Card>
  )
}

function ReportAccounts({ accounts }: { accounts: AccountAmount[] }) {
  return (
    <Card>
      <CardHeader><CardTitle>Per rekening</CardTitle></CardHeader>
      <CardContent>
        <ShareBar
          parts={accounts.map(a => ({
            id: a.account_id,
            name: a.account_name,
            pct: a.share_pct,
            value: <><RupiahText amount={a.amount} /> <span className="text-xs text-muted-foreground">· {a.share_pct}%</span></>
          }))}
        />
      </CardContent>
    </Card>
  )
}

/** What the report covers. */
function coverage(report: Report): string {
  if (report.kind === 'day') return shortDate(report.date)
  if (report.kind === 'period') return `${shortDate(report.from)} – ${shortDate(report.to)}`
  const running = report.is_month_to_date
  if (report.period_mode === 'payday' && (report.payday_day ?? 1) > 1 && report.period_from && report.period_to) {
    return `${report.month_label} · ${shortRange(report.period_from, running && report.counted_to ? report.counted_to : report.period_to)}`
  }
  return running ? `${report.month_label} · s.d. tgl ${report.days_counted}` : report.month_label
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium tabular-nums">{value}</dd>
    </div>
  )
}

function Loading() {
  return (
    <Card>
      <CardContent className="space-y-3">
        <Skeleton className="h-8 w-40" />
        <Skeleton className="h-4 w-full" />
        <Skeleton className="h-4 w-2/3" />
      </CardContent>
    </Card>
  )
}

/** Same reports as the Slack /numi command, laid out for the screen. */
export function ReportsPage({ token, periodConfig, refreshRef, onError }: Props) {
  const [period, setPeriod] = useState<ReportPeriod>('today')
  const [month, setMonth] = useState(() => periodForDate(new Date(), periodConfig))
  const cfgKey = `${periodConfig?.mode ?? 'monthly'}:${periodConfig?.payday_day ?? 25}`
  const key = period === 'month' ? `month:${month}:${cfgKey}` : `${period}:${cfgKey}`
  const customPayday = isCustomPayday(periodConfig)

  useEffect(() => {
    setMonth(periodForDate(new Date(), periodConfig))
  }, [periodConfig])

  const { data: report, loading, failed, updating, reload } = usePageData<Report>({
    key: `report:${key}`,
    fetch: () => api.report(token, period, period === 'month' ? month : undefined),
    onError: err => onError(err, 'Gagal memuat laporan')
  })
  useEffect(() => {
    if (refreshRef) refreshRef.current = () => reload()
    return () => { if (refreshRef) refreshRef.current = null }
  }, [refreshRef, reload])

  const accounts = report?.accounts ?? []
  const top = report?.kind === 'month' ? report.top_expenses : []

  return (
    <div className="space-y-4 sm:space-y-5">
      <PageHeading
        title="Laporan"
        action={period === 'month' && <MonthPicker value={month} onChange={setMonth} period={periodConfig} compactOnMobile />}
      />
      <Tabs value={period} onValueChange={v => setPeriod(v as ReportPeriod)}>
        <TabsList className="w-full sm:w-fit">
          {PERIODS.map(p => (
            <TabsTrigger key={p.value} value={p.value}>
              {p.value === 'month' && customPayday ? 'Periode' : p.label}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      {failed ? <LoadError onRetry={() => void reload()} /> : !report ? (loading ? <Loading /> : null) : (
        <div aria-busy={updating} className={cn('space-y-4 transition-opacity sm:space-y-5', updating && 'opacity-60')}>
          <Card>
            <CardContent className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
              <div>
                <p className="text-xs text-muted-foreground">{coverage(report)}</p>
                <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums"><RupiahText amount={report.total_expense} /></p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {report.transaction_count} transaksi
                  {report.kind === 'month' && report.previous.expense_change_pct !== null && (
                    <> · <Change pct={report.previous.expense_change_pct} /> dari {customPayday ? 'periode' : 'bulan'} lalu</>
                  )}
                </p>
              </div>
              {report.kind === 'month' ? (
                <dl className="grid grid-cols-2 gap-x-3 gap-y-4 sm:grid-cols-4 lg:gap-x-10">
                  <Stat label="Pemasukan" value={<RupiahText amount={report.total_income} />} />
                  <Stat label="Selisih" value={<RupiahText amount={report.net_cash_flow} />} />
                  <Stat label="Tabungan" value={report.total_income > 0 ? `${report.savings_rate_pct}%` : '–'} />
                  <Stat label="Rata-rata/hari" value={<RupiahText amount={report.daily_average_expense} />} />
                </dl>
              ) : report.total_income > 0 ? (
                <dl><Stat label="Pemasukan" value={<RupiahText amount={report.total_income} />} /></dl>
              ) : null}
            </CardContent>
          </Card>

          <div className={cn('grid items-start gap-4 sm:gap-5', (accounts.length > 0 || top.length > 0) && 'lg:grid-cols-2')}>
            <ReportCategories report={report} />
            {(accounts.length > 0 || top.length > 0) && (
              <div className="grid gap-4 sm:gap-5">
                {accounts.length > 0 && <ReportAccounts accounts={accounts} />}
                {top.length > 0 && (
                  <Card>
                    <CardHeader><CardTitle>Terbesar</CardTitle></CardHeader>
                    <CardContent>
                      <ul className="space-y-3">
                        {top.map((t, i) => (
                          <li key={i} className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="min-w-0 truncate">
                              {t.description || t.category_name}
                              <span className="text-xs text-muted-foreground"> · {shortDate(t.date)}</span>
                            </span>
                            <span className="shrink-0 tabular-nums"><RupiahText amount={t.amount} /></span>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}
          </div>

          {report.kind === 'month' && <ReviewCard token={token} month={report.month} period={periodConfig} onError={onError} />}
        </div>
      )}
    </div>
  )
}
