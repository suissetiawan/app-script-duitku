import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

interface Props {
  id?: string
  value: string
  onChange: (v: string) => void
  onComplete?: (v: string) => void
  disabled?: boolean
  autoFocus?: boolean
  invalid?: boolean
  label: string
}

/** 6-digit PIN field displayed as clean dots inside a single rounded pill (no segmented boxes). */
export function PinInput({ id, value, onChange, onComplete, disabled, autoFocus, invalid, label }: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (autoFocus && inputRef.current) inputRef.current.focus()
  }, [autoFocus])

  function handleChange(raw: string) {
    const digits = raw.replace(/\D/g, '').slice(0, 6)
    onChange(digits)
    if (digits.length === 6) onComplete?.(digits)
  }

  return (
    <div
      onClick={() => inputRef.current?.focus()}
      className={cn(
        'relative flex h-12 w-full max-w-64 cursor-text items-center justify-center gap-4 rounded-2xl border bg-background px-5 transition-all select-none',
        focused && 'border-ring ring-3 ring-ring/40',
        invalid && 'border-destructive ring-3 ring-destructive/20',
        disabled && 'cursor-not-allowed opacity-50'
      )}
    >
      <input
        ref={inputRef}
        id={id}
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="one-time-code"
        maxLength={6}
        value={value}
        disabled={disabled}
        aria-label={label}
        aria-invalid={invalid || undefined}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onChange={e => handleChange(e.target.value)}
        className="absolute inset-0 h-full w-full cursor-text opacity-0"
      />
      {Array.from({ length: 6 }, (_, i) => {
        const filled = i < value.length
        const current = focused && i === value.length
        return (
          <span
            key={i}
            aria-hidden
            className={cn(
              'size-3 rounded-full transition-all',
              filled
                ? cn('animate-numi-dot', invalid ? 'bg-destructive' : 'bg-primary')
                : current
                  ? 'scale-110 bg-primary/35 ring-2 ring-primary/30'
                  : 'bg-muted-foreground/25'
            )}
          />
        )
      })}
    </div>
  )
}
