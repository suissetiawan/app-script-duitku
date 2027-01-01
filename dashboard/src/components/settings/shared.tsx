import { useRef, type ReactNode, type Touch } from 'react'
import { withinEditTap } from '@/lib/editTap'
import { ChevronRight, Info } from 'lucide-react'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'

/**
 * Info icon that reveals help text: hover/focus on desktop, tap on touch screens
 * (a plain tooltip never opens on mobile).
 */
export function InfoTip({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Popover>
      <PopoverTrigger
        openOnHover
        delay={150}
        aria-label={`Info: ${label}`}
        className="inline-flex size-5 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <Info className="size-3.5" />
      </PopoverTrigger>
      <PopoverContent side="top" className="w-max max-w-64 p-2.5 text-xs leading-relaxed text-popover-foreground">
        {children}
      </PopoverContent>
    </Popover>
  )
}

/** Label + control. Help text never sits under the field; it lives behind ⓘ (docs/DESIGN_RULES.md). */
export function Field({ id, label, hint, tip, children, className }: {
  id: string; label: string; hint?: string; tip?: string; children: ReactNode; className?: string
}) {
  const help = tip || hint
  return (
    <div className={cn('grid gap-1.5', className)}>
      <div className="flex items-center gap-1">
        <Label htmlFor={id}>{label}</Label>
        {help && <InfoTip label={label}>{help}</InfoTip>}
      </div>
      {children}
    </div>
  )
}

/** One settings item: name, one line of facts, and the whole row opens its form. */
export function EditRow({ name, meta, inactive, onOpen }: { name: string; meta?: string; inactive?: boolean; onOpen: () => void }) {
  const tap = useRef<Touch | null>(null)
  const line = [inactive && 'Nonaktif', meta].filter(Boolean).join(' · ')
  return (
    <li>
      <button
        type="button"
        data-edit-row=""
        onClick={onOpen}
        onTouchStart={event => {
          tap.current = event.touches.length === 1 ? event.touches[0] : null
        }}
        onTouchMove={event => {
          const start = tap.current
          const current = event.touches[0]
          if (!start || event.touches.length !== 1 || !withinEditTap(start, current)) {
            tap.current = null
          }
        }}
        onTouchCancel={() => { tap.current = null }}
        onTouchEnd={event => {
          const start = tap.current
          tap.current = null
          if (!start || !event.cancelable || event.touches.length) return
          const end = event.changedTouches[0]
          if (!withinEditTap(start, end)) return
          event.preventDefault()
          event.currentTarget.click()
        }}
        className="flex min-h-16 w-full touch-manipulation select-none items-center gap-3 px-(--card-spacing) py-2 text-left sm:min-h-14 hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-muted"
      >
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-sm font-medium', inactive && 'text-muted-foreground')}>{name}</span>
          {line && <span className="block truncate text-xs text-muted-foreground">{line}</span>}
        </span>
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
      </button>
    </li>
  )
}

/** Section title only; an optional explanation goes behind ⓘ, never as a subtitle. */
export function SectionHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-1">
        <h2 className="font-heading text-base font-semibold">{title}</h2>
        {description && <InfoTip label={title}>{description}</InfoTip>}
      </div>
      {action && <div className="max-w-full shrink-0">{action}</div>}
    </div>
  )
}

/** Switch row with a title; explanation behind ⓘ. */
export function SwitchRow({ title, tip, children }: { title: string; tip?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
      <span className="flex items-center gap-1">
        <span className="text-sm font-medium">{title}</span>
        {tip && <InfoTip label={title}>{tip}</InfoTip>}
      </span>
      {children}
    </div>
  )
}
