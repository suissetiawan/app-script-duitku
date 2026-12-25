import { CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import { InfoTip } from '@/components/settings/shared'
import { shortRange } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { BudgetProgress, PeriodInfo, PeriodProgress } from '@/lib/types'

interface Props {
  period?: PeriodInfo
  progress?: PeriodProgress
  budgets?: BudgetProgress[]
  totalExpense: number
  loading: boolean
}

/** Right half of the first card: how much is safe to spend per day until the period ends. */
export function PaceCard({ period, progress, budgets, totalExpense, loading }: Props) {
  if (!progress || !period) {
    if (!loading) return null
    return (
      <div className="flex flex-col gap-3">
        <CardHeader><CardTitle>Pace periode</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-8 w-28" />
          <Skeleton className="h-2 w-full" />
        </CardContent>
      </div>
    )
  }

  const planned = (budgets ?? []).reduce((s, b) => s + (b.planned_amount || 0), 0)
  const actualBudgeted = (budgets ?? []).reduce((s, b) => s + (b.actual_spending || 0), 0)
  const remaining = planned - actualBudgeted
  const hasBudget = planned > 0
  const usedPct = hasBudget ? Math.round((actualBudgeted / planned) * 100) : 0
  const dailyAvg = progress.days_counted > 0 ? Math.round(totalExpense / progress.days_counted) : 0
  const safeDaily = hasBudget && progress.days_left > 0 ? Math.max(0, Math.floor(remaining / progress.days_left)) : 0
  const isOver = hasBudget && remaining < 0
  const isFast = hasBudget && !isOver && progress.is_current && usedPct > progress.elapsed_pct + 10
  const showsBudget = hasBudget && progress.is_current

  return (
    <div className="flex flex-col gap-3">
      <CardHeader className="flex flex-row items-center gap-1">
        <CardTitle className="truncate">Pace periode</CardTitle>
        <InfoTip label="Pace periode">
          {showsBudget
            ? <>Sisa anggaran dibagi sisa hari. Garis tegak di bar adalah hari ini.</>
            : <>Total pengeluaran dibagi jumlah hari.</>}
          <span className="mt-1 block text-muted-foreground">Periode {shortRange(period.from, period.to)}</span>
        </InfoTip>
      </CardHeader>
      <CardContent>
        <p className={cn('text-2xl font-semibold tracking-tight tabular-nums', showsBudget && isOver && 'text-destructive')}>
          <RupiahText amount={showsBudget ? (isOver ? remaining : safeDaily) : dailyAvg} />
        </p>
        <p className="mt-1 text-xs text-muted-foreground">
          {showsBudget ? (isOver ? 'Anggaran terlewati' : isFast ? 'Jatah per hari, agak cepat' : 'Jatah aman per hari') : 'Rata-rata per hari'}
        </p>
        <div className="relative mt-3">
          <Progress
            value={Math.min(100, hasBudget ? usedPct : progress.elapsed_pct)}
            aria-label={hasBudget ? `Anggaran terpakai ${usedPct}%` : `Periode berjalan ${progress.elapsed_pct}%`}
            className={cn(
              isOver && '[&_[data-slot=progress-indicator]]:bg-destructive',
              isFast && '[&_[data-slot=progress-indicator]]:bg-warning'
            )}
          />
          {showsBudget && (
            <span
              aria-hidden
              style={{ left: `${Math.min(99, Math.max(1, progress.elapsed_pct))}%` }}
              className="pointer-events-none absolute -top-1 h-3.5 w-0.5 rounded-full bg-foreground/60"
            />
          )}
        </div>
        <div className="mt-2 flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
          <span>Hari {progress.days_counted}/{progress.days_in_month}</span>
          {hasBudget && <span>{usedPct}%</span>}
        </div>
      </CardContent>
    </div>
  )
}
