import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import { shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { TodaySnapshot } from '@/lib/types'

/** Today's spending, independent of the month picker. */
export function TodayCard({ data, loading }: { data?: TodaySnapshot; loading: boolean }) {
  const rows = (data?.categories ?? []).filter(c => c.amount > 0 || c.daily_limit > 0)
  const over = rows.filter(c => c.is_over_limit).length

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Hari ini</CardTitle>
        <CardDescription className="text-[13px] sm:text-xs">{data ? shortDate(data.date) : 'Pengeluaran hari ini'}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading && !data ? (
          <div className="space-y-3">
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : !data ? null : (
          <>
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <p className="text-3xl font-semibold tabular-nums tracking-tight sm:text-2xl">
                <RupiahText amount={data.total_expense} />
              </p>
              <p className="text-[13px] text-muted-foreground sm:text-xs">
                {data.transaction_count} transaksi
                {data.total_income > 0 && <> · masuk <RupiahText amount={data.total_income} /></>}
                {over > 0 && <span className="text-destructive"> · {over} kategori lewat batas</span>}
              </p>
            </div>
            {rows.length === 0 ? (
              <p className="text-[15px] text-muted-foreground sm:text-sm">Belum ada pengeluaran.</p>
            ) : (
              <ul className="grid gap-x-8 gap-y-3.5 sm:grid-cols-2 sm:gap-y-3">
                {rows.map(c => {
                  const pct = c.daily_limit > 0 ? Math.round((c.amount / c.daily_limit) * 100) : 0
                  return (
                    <li key={c.category_id} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
                        <span className="truncate">{c.category_name}</span>
                        <span className={cn('shrink-0 tabular-nums', c.is_over_limit && 'text-destructive')}>
                          <RupiahText amount={c.amount} />
                          {c.daily_limit > 0 && (
                            <span className="text-muted-foreground"> / <RupiahText amount={c.daily_limit} /></span>
                          )}
                        </span>
                      </div>
                      {c.daily_limit > 0 && (
                        <Progress
                          value={Math.min(100, pct)}
                          aria-label={`${c.category_name} ${pct}% dari batas harian`}
                          className={cn(c.is_over_limit && '[&_[data-slot=progress-indicator]]:bg-destructive')}
                        />
                      )}
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
