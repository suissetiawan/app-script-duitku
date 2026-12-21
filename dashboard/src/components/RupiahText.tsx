import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { COMPACT_FROM, formatCompactRupiah, formatRupiah } from '@/lib/format'
import { cn } from '@/lib/utils'

interface Props {
  amount: number | string | undefined | null
  prefix?: string
  compactFrom?: number
  className?: string
}

/**
 * Displays a compact rupiah string (`Rp216 rb`, `Rp253,2 jt`) when `abs(amount) >= compactFrom`.
 * Hovering or tapping reveals the exact amount (`Rp253.203.000`) with no underline clutter.
 */
export function RupiahText({ amount, prefix = '', compactFrom = COMPACT_FROM, className }: Props) {
  const full = `${prefix}${formatRupiah(amount)}`
  const compact = `${prefix}${formatCompactRupiah(amount, compactFrom)}`

  if (compact === full) {
    return <span className={cn('tabular-nums', className)}>{full}</span>
  }

  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={120}
        aria-label={full}
        onClick={e => e.stopPropagation()}
        className={cn(
          'inline-flex cursor-pointer items-baseline text-left tabular-nums focus-visible:rounded-sm focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
          className
        )}
      >
        {compact}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-max px-2.5 py-1.5 text-xs font-medium tabular-nums">
        {full}
      </PopoverContent>
    </Popover>
  )
}
