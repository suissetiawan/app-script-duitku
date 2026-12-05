import type { ReactNode } from 'react'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import { cn } from '@/lib/utils'
import { percent } from '@/lib/format'
import type { Summary } from '@/lib/types'

export function KpiCards({ summary, loading }: { summary?: Summary; loading: boolean }) {
  const net = summary?.net_cash_flow ?? 0
  const items: { label: string; value: ReactNode; tone: string }[] = [
    { label: 'Pemasukan', value: <RupiahText amount={summary?.total_income} />, tone: '' },
    { label: 'Pengeluaran', value: <RupiahText amount={summary?.total_expense} />, tone: '' },
    {
      label: 'Arus kas bersih',
      value: <RupiahText amount={net} />,
      tone: net > 0 ? 'text-success' : net < 0 ? 'text-destructive' : ''
    },
    { label: 'Rasio tabungan', value: percent(summary?.savings_rate ?? 0), tone: '' }
  ]

  return (
    <section aria-label="Ringkasan bulan ini" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(item => (
        <Card key={item.label} size="sm">
          <CardContent className="space-y-1.5">
            <p className="text-[13px] text-muted-foreground sm:text-xs">{item.label}</p>
            {loading ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <p className={cn('text-xl font-semibold tabular-nums tracking-tight', item.tone)}>
                {item.value}
              </p>
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
