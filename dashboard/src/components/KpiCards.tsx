import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import { formatRupiah, percent } from '@/lib/format'
import type { Summary } from '@/lib/types'

export function KpiCards({ summary, loading }: { summary?: Summary; loading: boolean }) {
  const net = summary?.net_cash_flow ?? 0
  const items = [
    { label: 'Pemasukan', value: formatRupiah(summary?.total_income), tone: '' },
    { label: 'Pengeluaran', value: formatRupiah(summary?.total_expense), tone: '' },
    {
      label: 'Arus kas bersih',
      value: formatRupiah(net),
      tone: net > 0 ? 'text-emerald-700 dark:text-emerald-400' : net < 0 ? 'text-destructive' : ''
    },
    { label: 'Rasio tabungan', value: percent(summary?.savings_rate ?? 0), tone: '' }
  ]

  return (
    <section aria-label="Ringkasan bulan ini" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {items.map(item => (
        <Card key={item.label} size="sm">
          <CardContent className="space-y-1.5">
            <p className="text-xs text-muted-foreground">{item.label}</p>
            {loading ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <p className={cn('truncate text-lg font-semibold tabular-nums tracking-tight sm:text-xl', item.tone)}>
                {item.value}
              </p>
            )}
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
