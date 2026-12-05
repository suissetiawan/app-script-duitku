import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { InfoTip } from '@/components/settings/shared'
import { formatRupiah, shortRange } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { BudgetProgress, PeriodInfo, PeriodProgress } from '@/lib/types'

interface Props {
  period?: PeriodInfo
  progress?: PeriodProgress
  budgets?: BudgetProgress[]
  totalExpense: number
  loading: boolean
}

export function PaceCard({ period, progress, budgets, totalExpense, loading }: Props) {
  if (loading && !progress) {
    return (
      <Card>
        <CardHeader><CardTitle className="text-base sm:text-sm">Pace periode</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-7 w-36" />
          <Skeleton className="h-2 w-full" />
        </CardContent>
      </Card>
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

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <CardTitle className="text-base sm:text-sm">Pace periode</CardTitle>
          <InfoTip label="Pace periode">
            Membandingkan hari berjalan dengan pemakaian anggaran agar belanja tetap aman sampai gajian berikutnya.
          </InfoTip>
        </div>
        <span className="text-[13px] text-muted-foreground tabular-nums sm:text-xs">
          {shortRange(period.from, period.to)}
        </span>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-[13px] text-muted-foreground sm:text-xs">
              {hasBudget && progress.is_current
                ? (isOver ? 'Anggaran terlewati' : 'Jatah aman/hari')
                : 'Rata-rata/hari'}
            </p>
            <p className={cn('text-2xl font-semibold tabular-nums tracking-tight', isOver && 'text-destructive')}>
              {hasBudget && progress.is_current
                ? (isOver ? `−${formatRupiah(-remaining)}` : formatRupiah(safeDaily))
                : formatRupiah(dailyAvg)}
            </p>
          </div>
          <div className="text-right text-[13px] text-muted-foreground tabular-nums sm:text-xs">
            <p>Hari ke-{progress.days_counted} dari {progress.days_in_month} ({progress.elapsed_pct}%)</p>
            {hasBudget ? (
              <p className={cn(isOver ? 'text-destructive' : isFast ? 'text-warning' : '')}>
                Anggaran {usedPct}%{progress.is_current && !isOver ? ` · sisa ${progress.days_left} hari` : ''}
              </p>
            ) : (
              <p>Total {formatRupiah(totalExpense)}</p>
            )}
          </div>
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
      </CardContent>
    </Card>
  )
}
