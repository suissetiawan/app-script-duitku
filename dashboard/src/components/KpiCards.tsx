import type { ReactNode } from 'react'
import { ArrowDownToLine, ArrowRightLeft, ArrowUpFromLine, type LucideIcon } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import type { Summary } from '@/lib/types'

/** Period totals in one card. The savings rate lives in Laporan. */
export function KpiCards({ summary, loading }: { summary?: Summary; loading: boolean }) {
  const items: { label: string; value: ReactNode; Icon: LucideIcon }[] = [
    { label: 'Pemasukan', value: <RupiahText amount={summary?.total_income} />, Icon: ArrowDownToLine },
    { label: 'Pengeluaran', value: <RupiahText amount={summary?.total_expense} />, Icon: ArrowUpFromLine },
    { label: 'Selisih', value: <RupiahText amount={summary?.net_cash_flow ?? 0} />, Icon: ArrowRightLeft }
  ]

  return (
    <Card className="justify-center">
      <dl aria-label="Ringkasan periode" className="grid grid-cols-3 divide-x px-(--card-spacing)">
        {items.map(({ label, value, Icon }) => (
          <div key={label} className="min-w-0 space-y-1.5 px-2.5 first:pl-0 last:pr-0 sm:px-5">
            <Icon className="size-4 text-muted-foreground" aria-hidden />
            <dt className="truncate text-xs text-muted-foreground">{label}</dt>
            <dd className="text-base font-semibold tracking-tight whitespace-nowrap tabular-nums sm:text-2xl lg:text-base xl:text-2xl">
              {loading ? <Skeleton className="h-6 w-full max-w-24" /> : value}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
