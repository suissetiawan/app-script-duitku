import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailDialog, OpenableHeader } from '@/components/DetailDialog'
import { RupiahText } from '@/components/RupiahText'
import { NumiMascot } from '@/components/brand'
import { InfoTip } from '@/components/settings/shared'
import { api } from '@/lib/api'
import { digitsOnly, formatRupiah, groupDigits, isCustomPayday, shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CoffeeStats, PeriodConfig } from '@/lib/types'

interface Props {
  token: string
  /** Selected period; null until the overview has loaded. */
  month: string | null
  /** Stats that came with the overview; without them the card loads its own. */
  data?: CoffeeStats | null
  /** Changes whenever the overview is refreshed, so this card refreshes with it. */
  refreshKey?: string
  onBudgetSaved: () => void
  periodConfig?: PeriodConfig
  onError: (err: unknown, title: string) => void
}

function MiniStat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="min-w-0 space-y-0.5">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="truncate text-sm font-medium tabular-nums">{value}</p>
    </div>
  )
}

function changeText(pct: number | null, vs: string): string | null {
  if (pct === null) return null
  return `${pct > 0 ? '▲' : pct < 0 ? '▼' : '='}${Math.abs(pct)}% ${vs}`
}

/** Daily coffee budget editor (0 or empty switches the budget off). */
function BudgetForm({ token, current, onSaved, onError }: {
  token: string
  current: number
  onSaved: (dailyBudget: number) => void
  onError: (err: unknown, title: string) => void
}) {
  const [draft, setDraft] = useState(current > 0 ? String(current) : '')
  const [saving, setSaving] = useState(false)
  const next = Number(draft || '0')
  const dirty = next !== current

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (!dirty || saving) return
    setSaving(true)
    try {
      const res = await api.saveCoffeeSettings(token, { daily_budget: next })
      onSaved(res.daily_budget)
      toast.success(res.daily_budget > 0 ? 'Budget kopi tersimpan ✨' : 'Budget kopi dimatikan')
    } catch (err) {
      onError(err, 'Gagal menyimpan budget kopi')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <label htmlFor="coffee-budget" className="text-sm font-medium">Budget harian</label>
        <InfoTip label="Budget harian">
          Batas kopi per hari untuk Coffee Corner. Kosongkan atau isi 0 untuk mematikan. Tidak mengubah anggaran kategori.
        </InfoTip>
      </div>
      <div className="flex gap-2">
        <div className="relative min-w-0 flex-1">
          <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">Rp</span>
          <Input
            id="coffee-budget"
            inputMode="numeric"
            className="pl-8 text-right tabular-nums"
            placeholder="0"
            value={groupDigits(draft)}
            onChange={e => setDraft(digitsOnly(e.target.value).slice(0, 8))}
          />
        </div>
        <Button type="submit" disabled={!dirty || saving}>{saving ? 'Menyimpan…' : 'Simpan'}</Button>
      </div>
    </form>
  )
}

/**
 * Coffee Corner: coffee spending for the selected period plus today's coffee against an
 * optional daily budget. A read-only view of expenses that mention coffee, so it is
 * already inside the totals and never adds to them.
 */
export function CoffeeCornerCard({ token, month, data, refreshKey, onBudgetSaved, periodConfig, onError }: Props) {
  const [stats, setStats] = useState<CoffeeStats>()
  const [open, setOpen] = useState(false)
  const onErrorRef = useRef(onError)
  useEffect(() => { onErrorRef.current = onError }, [onError])

  useEffect(() => {
    setStats(data ?? undefined) // another month's numbers are never shown
    if (data || !month) return
    let stale = false
    api.coffee(token, month)
      .then(res => { if (!stale) setStats(res) })
      .catch(err => { if (!stale) onErrorRef.current(err, 'Gagal memuat Coffee Corner') })
    return () => { stale = true }
  }, [token, month, data, refreshKey])

  function applyBudget(dailyBudget: number) {
    setStats(s => s && {
      ...s,
      daily_budget: dailyBudget,
      over_budget_days: dailyBudget > 0 ? s.daily.filter(d => d.amount > dailyBudget).length : 0
    })
    onBudgetSaved()
  }

  const payday = isCustomPayday(periodConfig)
  const change = changeText(stats?.previous.change_pct ?? null, payday ? 'vs periode lalu' : 'vs bln lalu')
  const budget = stats?.daily_budget ?? 0
  const chartMax = stats ? stats.daily.reduce((m, d) => Math.max(m, d.amount), budget) : 0
  const hasSpend = !!stats && stats.daily.some(d => d.amount > 0)
  const today = stats?.today ?? null
  const over = !!today && budget > 0 && today.total > budget
  const pct = today && budget > 0 ? Math.round((today.total / budget) * 100) : 0

  return (
    <Card className="h-full bg-coffee-cream ring-coffee-foam">
      <OpenableHeader title="Coffee Corner" onOpen={stats ? () => setOpen(true) : undefined} />
      <CardContent className="flex flex-1 items-start gap-4">
        {!stats ? (
          <div className="flex-1 space-y-2">
            <Skeleton className="h-8 w-32 bg-coffee-foam" />
            <Skeleton className="h-4 w-2/3 bg-coffee-foam" />
          </div>
        ) : (
          <div className="min-w-0 flex-1">
            {today ? (
              <>
                <p className={cn('flex flex-wrap items-baseline gap-x-1 text-2xl font-semibold tracking-tight tabular-nums', over && 'text-destructive')}>
                  <RupiahText amount={today.total} />
                  {budget > 0 && <span className="text-sm font-normal whitespace-nowrap text-muted-foreground">/ <RupiahText amount={budget} /></span>}
                </p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">Kopi hari ini{today.count > 0 && ` · ${today.count}x`}</p>
                {budget > 0 && (
                  <Progress
                    value={Math.min(100, pct)}
                    aria-label={`Kopi hari ini ${pct}% dari budget harian`}
                    className={cn('mt-3 [&_[data-slot=progress-track]]:bg-coffee-foam [&_[data-slot=progress-indicator]]:bg-coffee-latte', over && '[&_[data-slot=progress-indicator]]:bg-destructive')}
                  />
                )}
              </>
            ) : stats.count === 0 ? (
              <p className="text-sm text-muted-foreground">Belum ada kopi.</p>
            ) : (
              <>
                <p className="text-2xl font-semibold tracking-tight tabular-nums"><RupiahText amount={stats.total} /></p>
                <p className="mt-1 text-xs text-muted-foreground tabular-nums">{stats.month_label} · {stats.count}x</p>
              </>
            )}
          </div>
        )}
        <NumiMascot mood="coffee" size={80} className="size-20 shrink-0" />
      </CardContent>

      {stats && (
        <DetailDialog open={open} onOpenChange={setOpen} title="Coffee Corner" info="Pengeluaran yang menyebut kopi di keterangan, merchant, atau nama kategori. Sudah termasuk di total pengeluaran.">
          <div className="space-y-5">
            {stats.count > 0 && (
              <>
                <div className="space-y-1">
                  <p className="text-2xl font-semibold tabular-nums tracking-tight"><RupiahText amount={stats.total} /></p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {stats.month_label} · {stats.count} transaksi{change && <> · {change}</>}
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <MiniStat label="Rata-rata" value={<RupiahText amount={stats.average} />} />
                  <MiniStat label="Hari ngopi" value={stats.coffee_days} />
                  <MiniStat label="Per hari" value={<RupiahText amount={stats.daily_average} />} />
                  <MiniStat label="Porsi" value={`${stats.share_pct}%`} />
                  {stats.favorite && <MiniStat label="Favorit" value={stats.favorite.name} />}
                  {budget > 0 && <MiniStat label="Lewat budget" value={`${stats.over_budget_days} hari`} />}
                </div>
              </>
            )}

            <BudgetForm key={budget} token={token} current={budget} onSaved={applyBudget} onError={onError} />

            {hasSpend && (
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Kopi harian</p>
                <div className="relative flex h-20 items-end gap-[2px]" role="img" aria-label="Pengeluaran kopi harian">
                  {stats.daily.map(d => (
                    <span
                      key={d.date}
                      title={`${shortDate(d.date)}: ${formatRupiah(d.amount)}${d.count ? ` · ${d.count}x` : ''}`}
                      style={{ height: `${d.amount > 0 ? Math.max(8, Math.round((d.amount / chartMax) * 100)) : 4}%` }}
                      className={cn(
                        'flex-1 rounded-t-sm',
                        d.amount === 0 ? 'bg-muted' : budget > 0 && d.amount > budget ? 'bg-destructive/60' : 'bg-coffee-latte'
                      )}
                    />
                  ))}
                  {budget > 0 && (
                    <span
                      aria-hidden
                      className="pointer-events-none absolute inset-x-0 border-t border-dashed border-foreground/40"
                      style={{ bottom: `${Math.round((budget / chartMax) * 100)}%` }}
                    />
                  )}
                </div>
                <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                  <span>{shortDate(stats.daily[0].date)}</span>
                  <span>{shortDate(stats.daily[stats.daily.length - 1].date)}</span>
                </div>
              </div>
            )}

            {stats.places.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Tempat favorit</p>
                <ul className="space-y-2">
                  {stats.places.map(p => (
                    <li key={p.name} className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">{p.name}<span className="text-xs text-muted-foreground"> · {p.count}x</span></span>
                      <span className="shrink-0 tabular-nums"><RupiahText amount={p.amount} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {stats.recent.length > 0 && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Terbaru</p>
                <ul className="space-y-2">
                  {stats.recent.map(t => (
                    <li key={t.transaction_id} className="flex items-baseline justify-between gap-3 text-sm">
                      <span className="min-w-0 truncate">
                        {t.description || t.merchant_name || t.category_name}
                        <span className="text-xs text-muted-foreground"> · {shortDate(t.date)}</span>
                      </span>
                      <span className="shrink-0 tabular-nums"><RupiahText amount={t.amount} /></span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </DetailDialog>
      )}
    </Card>
  )
}
