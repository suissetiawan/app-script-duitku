import { useEffect, useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import { formatRupiah, shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { DailyTrendPoint } from '@/lib/types'

interface Props {
  data?: DailyTrendPoint[]
  loading: boolean
}

export function DailyTrendCard({ data, loading }: Props) {
  const [selected, setSelected] = useState<DailyTrendPoint | null>(null)

  useEffect(() => { setSelected(null) }, [data])

  if (loading && !data) {
    return (
      <Card>
        <CardHeader><CardTitle className="text-base sm:text-sm">Tren harian</CardTitle></CardHeader>
        <CardContent><Skeleton className="h-28 w-full" /></CardContent>
      </Card>
    )
  }

  const points = data ?? []
  const max = points.reduce((m, p) => Math.max(m, p.amount), 0)
  const activeDays = points.filter(p => p.amount > 0)
  const peak = activeDays.reduce<DailyTrendPoint | null>((best, p) => (!best || p.amount > best.amount ? p : best), null)
  const shown = selected || peak

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle className="text-base sm:text-sm">Tren harian</CardTitle>
        {shown && max > 0 && (
          <span className="text-[13px] text-muted-foreground tabular-nums sm:text-xs">
            {shortDate(shown.date)} · <RupiahText amount={shown.amount} />
          </span>
        )}
      </CardHeader>
      <CardContent>
        {max === 0 ? (
          <p className="py-6 text-center text-[15px] text-muted-foreground sm:text-sm">Belum ada pengeluaran.</p>
        ) : (
          <div className="space-y-2">
            <div className="flex h-28 items-end gap-[2px] sm:gap-1" role="list" aria-label="Pengeluaran harian">
              {points.map(p => {
                const heightPct = p.amount > 0 ? Math.max(8, Math.round((p.amount / max) * 100)) : 4
                const isSelected = shown?.date === p.date
                return (
                  <button
                    key={p.date}
                    type="button"
                    role="listitem"
                    aria-label={`${shortDate(p.date)}: ${formatRupiah(p.amount)}`}
                    onClick={() => setSelected(p)}
                    onMouseEnter={() => setSelected(p)}
                    className="group flex h-full flex-1 items-end focus:outline-none"
                  >
                    <span
                      style={{ height: `${heightPct}%` }}
                      className={cn(
                        'w-full rounded-t-sm transition-colors',
                        p.amount === 0
                          ? 'bg-muted'
                          : isSelected
                            ? 'bg-primary'
                            : 'bg-primary/45 group-hover:bg-primary/75'
                      )}
                    />
                  </button>
                )
              })}
            </div>
            {points.length >= 2 && (
              <div className="flex justify-between text-xs text-muted-foreground tabular-nums">
                <span>{shortDate(points[0].date)}</span>
                <span>{shortDate(points[points.length - 1].date)}</span>
              </div>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
