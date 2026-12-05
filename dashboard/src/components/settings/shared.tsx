import type { ReactNode } from 'react'
import { Info } from 'lucide-react'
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

export function Chips({ value }: { value?: string }) {
  const items = String(value || '').split(',').map(v => v.trim()).filter(Boolean)
  if (!items.length) return null
  return (
    <div className="flex flex-wrap gap-1">
      {items.map(v => (
        <span key={v} className="rounded-md bg-muted px-1.5 py-0.5 text-xs text-muted-foreground">{v}</span>
      ))}
    </div>
  )
}

/** Section title only; an optional explanation goes behind ⓘ, never as a subtitle. */
export function SectionHeader({ title, description, action }: { title: string; description?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-1">
        <h2 className="text-sm font-semibold">{title}</h2>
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
