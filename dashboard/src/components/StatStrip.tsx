import type { LucideIcon } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { RupiahText } from '@/components/RupiahText'

/** Three related totals in one card, in a neutral colour. */
export function StatStrip({ label, items, loading }: {
  label: string
  items: { label: string; amount: number; Icon?: LucideIcon }[]
  loading: boolean
}) {
  return (
    <Card className="justify-center">
      <dl aria-label={label} className="grid grid-cols-3 divide-x px-(--card-spacing)">
        {items.map(({ label: name, amount, Icon }) => (
          <div key={name} className="min-w-0 space-y-1.5 px-2.5 first:pl-0 last:pr-0 sm:px-5">
            {Icon && <Icon className="size-4 text-muted-foreground" aria-hidden />}
            <dt className="truncate text-xs text-muted-foreground">{name}</dt>
            <dd className="text-base font-semibold tracking-tight whitespace-nowrap tabular-nums sm:text-2xl lg:text-base xl:text-2xl">
              {loading ? <Skeleton className="h-6 w-full max-w-24" /> : <RupiahText amount={amount} />}
            </dd>
          </div>
        ))}
      </dl>
    </Card>
  )
}
