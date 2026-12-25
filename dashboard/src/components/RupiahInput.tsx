import { Input } from '@/components/ui/input'
import { digitsOnly, groupDigits } from '@/lib/format'

/** The amount of a form: the largest field, exact digits with thousand separators. */
export function RupiahInput({ id, value, onChange, autoFocus }: {
  id: string
  value: string
  /** Receives digits only. */
  onChange: (digits: string) => void
  autoFocus?: boolean
}) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base text-muted-foreground">Rp</span>
      <Input
        id={id}
        inputMode="numeric"
        className="h-14 pl-10 text-2xl font-semibold tabular-nums sm:h-14 sm:text-2xl"
        placeholder="0"
        value={groupDigits(value)}
        onChange={e => onChange(digitsOnly(e.target.value))}
        autoFocus={autoFocus}
      />
    </div>
  )
}
