import { useCallback, useEffect, useRef, useState, type MutableRefObject, type ReactNode } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { MonthPicker } from '@/components/MonthPicker'
import { ReviewCard } from '@/components/ReviewCard'
import { RupiahText } from '@/components/RupiahText'
import { api } from '@/lib/api'
import { isCustomPayday, periodForDate, shortDate, shortRange } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { PeriodConfig, Report, ReportPeriod } from '@/lib/types'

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

/** Expense change: up is red, down is green, unknown is hidden. */
function Change({ pct, suffix = '' }: { pct: number | null | undefined; suffix?: string }) {
  if (pct === null || pct === undefined) return null
  const tone = pct > 0 ? 'text-destructive' : pct < 0 ? 'text-success' : 'text-muted-foreground'
  return <span className={cn('tabular-nums', tone)}>{pct > 0 ? '▲' : pct < 0 ? '▼' : '='}{Math.abs(pct)}%{suffix}</span>
}

function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: string }) {
  return (
    <div className="space-y-0.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('text-sm font-medium tabular-nums', tone)}>{value}</p>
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
  const [report, setReport] = useState<Report>()
  const [loading, setLoading] = useState(false)
  const cache = useRef(new Map<string, Report>())
  const cfgKey = `${periodConfig?.mode ?? 'monthly'}:${periodConfig?.payday_day ?? 25}`
  const key = period === 'month' ? `month:${month}:${cfgKey}` : `${period}:${cfgKey}`
  const customPayday = isCustomPayday(periodConfig)

  useEffect(() => {
    setMonth(periodForDate(new Date(), periodConfig))
  }, [periodConfig])

  const latestKeyRef = useRef(key)
  useEffect(() => { latestKeyRef.current = key }, [key])

  const load = useCallback(async (force = false) => {
    if (force) cache.current.delete(key)
    else setReport(cache.current.get(key))
    setLoading(true)
    try {
      const r = await api.report(token, period, period === 'month' ? month : undefined)
      cache.current.set(key, r)
      if (latestKeyRef.current === key) setReport(r)
    } catch (err) {
      if (latestKeyRef.current === key) onError(err, 'Gagal memuat laporan')
    } finally {
      if (latestKeyRef.current === key) setLoading(false)
    }
  }, [token, period, month, key, onError])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (refreshRef) refreshRef.current = () => load(true)
    return () => { if (refreshRef) refreshRef.current = null }
  }, [refreshRef, load])

  return (
    <div className="space-y-4 sm:space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Tabs value={period} onValueChange={v => setPeriod(v as ReportPeriod)}>
          <TabsList className="w-full sm:w-auto">
            {PERIODS.map(p => (
              <TabsTrigger key={p.value} value={p.value}>
                {p.value === 'month' && customPayday ? 'Periode' : p.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {period === 'month' && <MonthPicker value={month} onChange={setMonth} period={periodConfig} />}
      </div>

      {!report ? (loading ? <Loading /> : null) : (
        <div className={cn('space-y-4 transition-opacity sm:space-y-6', loading && 'opacity-60')}>
          <Card>
            <CardContent className="space-y-4">
              <div className="space-y-1">
                <p className="text-[13px] text-muted-foreground sm:text-xs">
                  {report.kind === 'day' && shortDate(report.date)}
                  {report.kind === 'period' && `${shortDate(report.from)} – ${shortDate(report.to)}`}
                  {report.kind === 'month' && (
                    report.period_mode === 'payday' && (report.payday_day ?? 1) > 1 && report.period_from && report.period_to
                      ? `${report.month_label} · ${shortRange(report.period_from, report.is_month_to_date && report.counted_to ? report.counted_to : report.period_to)} · ${report.is_month_to_date ? `hari ${report.days_counted}/${report.days_in_month}` : `${report.days_in_month} hari`}`
                      : (report.is_month_to_date ? `${report.month_label} · s.d. tgl ${report.days_counted}` : report.month_label)
                  )}
                </p>
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <p className="text-3xl font-semibold tabular-nums tracking-tight sm:text-2xl">
                    <RupiahText amount={report.total_expense} />
                  </p>
                  <p className="text-[13px] text-muted-foreground sm:text-xs">
                    {report.transaction_count} transaksi
                    {report.kind === 'month' && report.previous.expense_change_pct !== null && (
                      <> · <Change pct={report.previous.expense_change_pct} suffix={report.period_mode === 'payday' && (report.payday_day ?? 1) > 1 ? ' vs periode lalu' : ' vs bln lalu'} /></>
                    )}
                  </p>
                </div>
              </div>
              {report.kind === 'month' ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <Stat label="Pemasukan" value={<RupiahText amount={report.total_income} />} />
                  <Stat
                    label="Selisih"
                    value={<RupiahText amount={report.net_cash_flow} />}
                    tone={report.net_cash_flow > 0 ? 'text-success' : report.net_cash_flow < 0 ? 'text-destructive' : ''}
                  />
                  <Stat label="Tabungan" value={report.total_income > 0 ? `${report.savings_rate_pct}%` : '–'} />
                  <Stat label="Rata-rata/hari" value={<RupiahText amount={report.daily_average_expense} />} />
                </div>
              ) : report.total_income > 0 ? (
                <Stat label="Pemasukan" value={<RupiahText amount={report.total_income} />} />
              ) : null}
            </CardContent>
          </Card>

          <div className="grid gap-4 sm:gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader><CardTitle className="text-base sm:text-sm">Per kategori</CardTitle></CardHeader>
              <CardContent>
                {(() => {
                  const rows = report.kind === 'day'
                    ? report.categories.filter(c => c.amount > 0 || c.daily_limit > 0)
                    : report.categories.filter(c => c.amount > 0)
                  if (!rows.length) return <p className="py-6 text-center text-[15px] text-muted-foreground sm:text-sm">Belum ada pengeluaran.</p>
                  return (
                    <ul className="space-y-4">
                      {rows.map(c => {
                        const limit = 'daily_limit' in c ? c.daily_limit : 0
                        const over = 'is_over_limit' in c && c.is_over_limit
                        const pct = limit > 0 ? Math.round((c.amount / limit) * 100) : ('share_pct' in c ? c.share_pct : 0)
                        return (
                          <li key={c.category_id} className="space-y-1.5">
                            <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
                              <span className="truncate">{c.category_name}</span>
                              <span className={cn('shrink-0 tabular-nums', over && 'text-destructive')}>
                                <RupiahText amount={c.amount} />
                                {limit > 0
                                  ? <span className="text-muted-foreground"> / <RupiahText amount={limit} /></span>
                                  : <span className="text-muted-foreground"> · {pct}%</span>}
                                {'change_pct' in c && typeof c.change_pct === 'number' && <> <Change pct={c.change_pct} /></>}
                              </span>
                            </div>
                            <Progress
                              value={Math.min(100, pct)}
                              aria-label={`${c.category_name} ${pct}%`}
                              className={cn(over && '[&_[data-slot=progress-indicator]]:bg-destructive')}
                            />
                          </li>
                        )
                      })}
                    </ul>
                  )
                })()}
                {report.kind === 'month' && report.over_limit_days.length > 0 && (
                  <p className="mt-4 text-xs text-destructive">
                    Lewat batas harian: {report.over_limit_days.map(o => `${o.category_name} ${o.days} hari`).join(', ')}
                  </p>
                )}
              </CardContent>
            </Card>

            {(report.accounts?.length ?? 0) > 0 && (
              <Card>
                <CardHeader><CardTitle className="text-base sm:text-sm">Per rekening</CardTitle></CardHeader>
                <CardContent>
                  <ul className="space-y-4">
                    {report.accounts!.map(a => (
                      <li key={a.account_id} className="space-y-1.5">
                        <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
                          <span className="truncate">{a.account_name}</span>
                          <span className="shrink-0 tabular-nums">
                            <RupiahText amount={a.amount} /> <span className="text-muted-foreground">· {a.share_pct}%</span>
                          </span>
                        </div>
                        <Progress value={a.share_pct} aria-label={`${a.account_name} ${a.share_pct}%`} />
                      </li>
                    ))}
                  </ul>
                </CardContent>
              </Card>
            )}

            {report.kind === 'month' && (
              <>
                {report.budgets.length > 0 && (
                  <Card>
                    <CardHeader><CardTitle className="text-sm">Anggaran</CardTitle></CardHeader>
                    <CardContent>
                      <ul className="space-y-4">
                        {report.budgets.map(b => (
                          <li key={b.category_id} className="space-y-1.5">
                            <div className="flex items-baseline justify-between gap-3 text-sm">
                              <span className="truncate">{b.category_name}</span>
                              <span className={cn('shrink-0 tabular-nums', b.is_over && 'text-destructive')}>{b.used_pct}%</span>
                            </div>
                            <Progress
                              value={Math.min(100, b.used_pct)}
                              aria-label={`${b.category_name} ${b.used_pct}%`}
                              className={cn(b.is_over && '[&_[data-slot=progress-indicator]]:bg-destructive')}
                            />
                            <p className="text-xs text-muted-foreground tabular-nums">
                              <RupiahText amount={b.actual} /> / <RupiahText amount={b.planned} /> ·{' '}
                              {b.is_over
                                ? <>lebih <RupiahText amount={-b.remaining} /></>
                                : <>sisa <RupiahText amount={b.remaining} /></>}
                            </p>
                          </li>
                        ))}
                      </ul>
                    </CardContent>
                  </Card>
                )}
                {report.top_expenses.length > 0 && (
                  <Card>
                    <CardHeader><CardTitle className="text-sm">Terbesar</CardTitle></CardHeader>
                    <CardContent>
                      <ul className="space-y-3">
                        {report.top_expenses.map((t, i) => (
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
              </>
            )}
          </div>

          {report.kind === 'month' && <ReviewCard token={token} month={report.month} period={periodConfig} onError={onError} />}
        </div>
      )}
    </div>
  )
}
