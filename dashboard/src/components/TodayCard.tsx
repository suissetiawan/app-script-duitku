import type { ReactNode } from 'react'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import { shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { TodaySnapshot } from '@/lib/types'

/** Same spacing as a Card, without the surface: used when it shares a card with another block. */
export function Bare({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex flex-col gap-(--card-spacing)', className)}>{children}</div>
}

/**
 * Today's spending, independent of the month picker. `bare` drops the card surface so it
 * can sit beside Pace in one card. Category rows only show where there is room (md and up).
 */
export function TodayCard({ data, loading, bare }: { data?: TodaySnapshot; loading: boolean; bare?: boolean }) {
  const rows = (data?.categories ?? []).filter(c => c.amount > 0)
  const over = rows.filter(c => c.is_over_limit).length
  const Shell = bare ? Bare : Card

  return (
    <Shell>
      {/* Same shape as PaceCard (title, small caption, hero, one line) so the split card lines up. */}
      <CardHeader>
        <CardTitle className={bare ? 'text-sm' : 'text-base sm:text-sm'}>Hari ini</CardTitle>
        <CardDescription className="text-xs tabular-nums">{data ? shortDate(data.date) : '\u00a0'}</CardDescription>
      </CardHeader>
      <CardContent className={bare ? 'space-y-3' : 'space-y-4'}>
        {loading && !data ? (
          <div className="space-y-3">
            <Skeleton className="h-7 w-32" />
            <Skeleton className="h-4 w-full" />
          </div>
        ) : !data ? null : (
          <>
            <div className="space-y-1">
              <p className={cn('font-semibold tabular-nums tracking-tight', bare ? 'text-xl sm:text-2xl' : 'text-2xl')}>
                <RupiahText amount={data.total_expense} />
              </p>
              <p className={cn('text-muted-foreground', bare ? 'text-xs' : 'text-[13px] sm:text-xs')}>
                <span className="whitespace-nowrap">{data.transaction_count} transaksi</span>
                {data.total_income > 0 && <> · masuk <RupiahText amount={data.total_income} /></>}
                {over > 0 && <span className="whitespace-nowrap text-destructive"> · {over} lewat batas</span>}
              </p>
            </div>
            {rows.length === 0 ? (
              <p className="text-[15px] text-muted-foreground sm:text-sm">Belum ada pengeluaran.</p>
            ) : (
              <ul className="hidden gap-x-8 gap-y-3.5 md:grid md:grid-cols-2">
                {rows.slice(0, 4).map(c => {
                  const pct = c.daily_limit > 0 ? Math.round((c.amount / c.daily_limit) * 100) : 0
                  return (
                    <li key={c.category_id} className="space-y-1.5">
                      <div className="flex items-baseline justify-between gap-3 text-sm">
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
    </Shell>
  )
}
