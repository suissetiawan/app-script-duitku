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

export function Field({ id, label, hint, tip, children, className }: {
  id: string; label: string; hint?: string; tip?: string; children: ReactNode; className?: string
}) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <div className="flex items-center gap-1">
        <Label htmlFor={id}>{label}</Label>
        {tip && <InfoTip label={label}>{tip}</InfoTip>}
      </div>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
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

export function SectionHeader({ title, description, action }: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
      <div className="space-y-1">
        <h2 className="text-sm font-semibold">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}
