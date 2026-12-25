import { useState } from 'react'
import { CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailDialog, OpenableHeader } from '@/components/DetailDialog'
import { RupiahText } from '@/components/RupiahText'
import { shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { TodayCategory, TodaySnapshot } from '@/lib/types'

function CategoryLimitRow({ c }: { c: TodayCategory }) {
  const pct = c.daily_limit > 0 ? Math.round((c.amount / c.daily_limit) * 100) : 0
  return (
    <li className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="truncate">{c.category_name}</span>
        <span className={cn('shrink-0 tabular-nums', c.is_over_limit && 'text-destructive')}>
          <RupiahText amount={c.amount} />
          {c.daily_limit > 0 && <span className="text-muted-foreground"> / <RupiahText amount={c.daily_limit} /></span>}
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
}

/** Left half of the first card: today's spending, whatever month is selected. */
export function TodayCard({ data, loading }: { data?: TodaySnapshot; loading: boolean }) {
  const [open, setOpen] = useState(false)
  const rows = (data?.categories ?? []).filter(c => c.amount > 0 || c.daily_limit > 0)
  const over = rows.filter(c => c.is_over_limit).length

  return (
    <div className="flex flex-col gap-3">
      <OpenableHeader title="Hari ini" onOpen={rows.length ? () => setOpen(true) : undefined} />
      <CardContent>
        {!data ? (loading && (
          <div className="space-y-2">
            <Skeleton className="h-8 w-28" />
            <Skeleton className="h-4 w-24" />
          </div>
        )) : (
          <>
            <p className="text-2xl font-semibold tracking-tight tabular-nums"><RupiahText amount={data.total_expense} /></p>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">{shortDate(data.date)} · {data.transaction_count} transaksi</p>
            {over > 0 && <p className="mt-3 text-xs text-destructive">{over} kategori lewat batas</p>}
          </>
        )}
      </CardContent>
      {data && (
        <DetailDialog open={open} onOpenChange={setOpen} title={`Hari ini, ${shortDate(data.date)}`}>
          <div className="space-y-5">
            <div>
              <p className="text-2xl font-semibold tabular-nums"><RupiahText amount={data.total_expense} /></p>
              {data.total_income > 0 && <p className="text-xs text-muted-foreground">Pemasukan <RupiahText amount={data.total_income} /></p>}
            </div>
            <ul className="space-y-4">{rows.map(c => <CategoryLimitRow key={c.category_id} c={c} />)}</ul>
          </div>
        </DetailDialog>
      )}
    </div>
  )
}
