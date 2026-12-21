import type { ReactNode } from 'react'
import { CreditCard, PiggyBank, TrendingUp, Wallet, type LucideIcon } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'
import { cn } from '@/lib/utils'
import { percent } from '@/lib/format'
import type { Summary } from '@/lib/types'

/**
 * Four period totals as separate tiles. Phones: four across, icon above the label.
 * Large screens: icon beside the label and value.
 */
export function KpiCards({ summary, loading }: { summary?: Summary; loading: boolean }) {
  const net = summary?.net_cash_flow ?? 0
  const items: { label: string; value: ReactNode; tone: string; Icon: LucideIcon }[] = [
    { label: 'Pemasukan', value: <RupiahText amount={summary?.total_income} />, tone: '', Icon: Wallet },
    { label: 'Pengeluaran', value: <RupiahText amount={summary?.total_expense} />, tone: '', Icon: CreditCard },
    {
      label: 'Selisih',
      value: <RupiahText amount={net} />,
      tone: net > 0 ? 'text-success' : net < 0 ? 'text-destructive' : '',
      Icon: TrendingUp
    },
    { label: 'Tabungan', value: percent(summary?.savings_rate ?? 0), tone: '', Icon: PiggyBank }
  ]

  return (
    <section aria-label="Ringkasan periode" className="grid grid-cols-4 gap-2 sm:gap-3 lg:gap-4">
      {items.map(({ label, value, tone, Icon }) => (
        <Card key={label} size="sm">
          <CardContent className="flex min-w-0 flex-col items-center gap-1 px-1.5 text-center lg:flex-row lg:gap-3 lg:px-(--card-spacing) lg:text-left">
            <Icon className="size-5 shrink-0 text-muted-foreground lg:size-6" strokeWidth={1.8} aria-hidden />
            <div className="min-w-0 space-y-0.5">
              <p className="truncate text-xs text-muted-foreground">{label}</p>
              {loading ? (
                <Skeleton className="mx-auto h-5 w-14 lg:mx-0 lg:h-6 lg:w-24" />
              ) : (
                <p className={cn('truncate text-sm font-semibold tabular-nums tracking-tight sm:text-base lg:text-lg', tone)}>
                  {value}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      ))}
    </section>
  )
}
