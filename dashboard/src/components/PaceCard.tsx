import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import { InfoTip } from '@/components/settings/shared'
import { Bare } from '@/components/TodayCard'
import { shortRange } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { BudgetProgress, PeriodInfo, PeriodProgress } from '@/lib/types'

interface Props {
  period?: PeriodInfo
  progress?: PeriodProgress
  budgets?: BudgetProgress[]
  totalExpense: number
  loading: boolean
  /** Drop the card surface so it can share a card with Today. */
  bare?: boolean
}

export function PaceCard({ period, progress, budgets, totalExpense, loading, bare }: Props) {
  const Shell = bare ? Bare : Card
  if (loading && !progress) {
    return (
      <Shell>
        <CardHeader><CardTitle className="text-base sm:text-sm">Pace periode</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-2 w-full" />
        </CardContent>
      </Shell>
    )
  }

  if (!progress || !period) return null

  const planned = (budgets ?? []).reduce((s, b) => s + (b.planned_amount || 0), 0)
  const actualBudgeted = (budgets ?? []).reduce((s, b) => s + (b.actual_spending || 0), 0)
  const remaining = planned - actualBudgeted
  const hasBudget = planned > 0
  const usedPct = hasBudget ? Math.round((actualBudgeted / planned) * 100) : 0
  const dailyAvg = progress.days_counted > 0 ? Math.round(totalExpense / progress.days_counted) : 0
  const safeDaily = hasBudget && progress.days_left > 0 ? Math.max(0, Math.floor(remaining / progress.days_left)) : 0
  const isOver = hasBudget && remaining < 0
  const isFast = hasBudget && !isOver && progress.is_current && usedPct > progress.elapsed_pct + 10

  const heroAmount = hasBudget && progress.is_current
    ? (isOver ? remaining : safeDaily)
    : dailyAvg

  return (
    <Shell>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <CardTitle className={bare ? 'text-sm' : 'text-base sm:text-sm'}>Pace periode</CardTitle>
            <InfoTip label="Pace periode">
              Membandingkan hari berjalan dengan pemakaian anggaran agar belanja tetap aman sampai gajian berikutnya.
            </InfoTip>
          </div>
          <span className="hidden text-xs text-muted-foreground tabular-nums md:inline">
            {shortRange(period.from, period.to)}
          </span>
        </div>
        <CardDescription className="text-xs">
          {hasBudget && progress.is_current
            ? (isOver ? 'Anggaran terlewati' : 'Jatah aman/hari')
            : 'Rata-rata/hari'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div>
          <p className={cn('font-semibold tabular-nums tracking-tight', bare ? 'text-xl sm:text-2xl' : 'text-2xl', isOver && 'text-destructive')}>
            <RupiahText amount={heroAmount} />
          </p>
        </div>

        <div className="relative">
          <Progress
            value={Math.min(100, hasBudget ? usedPct : progress.elapsed_pct)}
            aria-label={hasBudget ? `Anggaran terpakai ${usedPct}%` : `Periode berjalan ${progress.elapsed_pct}%`}
            className={cn(
              isOver && '[&_[data-slot=progress-indicator]]:bg-destructive',
              isFast && '[&_[data-slot=progress-indicator]]:bg-warning'
            )}
          />
          {hasBudget && progress.is_current && (
            <span
              title={`Hari ke-${progress.days_counted} (${progress.elapsed_pct}%)`}
              style={{ left: `${Math.min(99, Math.max(1, progress.elapsed_pct))}%` }}
              className="pointer-events-none absolute -top-0.5 h-3 w-0.5 rounded-full bg-foreground/60"
            />
          )}
        </div>

        <div className={cn('flex items-center justify-between gap-x-3 text-muted-foreground tabular-nums', bare ? 'text-xs' : 'flex-wrap gap-y-1 text-[13px] sm:text-xs')}>
          <span>Hari ke-{progress.days_counted}/{progress.days_in_month}</span>
          {/* In the narrow split card on phones the bar already shows budget use. */}
          {hasBudget ? (
            <span className={cn(bare && 'hidden sm:inline', isOver ? 'text-destructive' : isFast ? 'text-warning' : '')}>
              Anggaran {usedPct}%
            </span>
          ) : (
            <span className={cn(bare && 'hidden sm:inline')}>Total <RupiahText amount={totalExpense} /></span>
          )}
        </div>
      </CardContent>
    </Shell>
  )
}
