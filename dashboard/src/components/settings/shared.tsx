import type { ReactNode } from 'react'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

export function Field({ id, label, hint, children, className }: {
  id: string; label: string; hint?: string; children: ReactNode; className?: string
}) {
  return (
    <div className={cn('grid gap-1.5', className)}>
      <Label htmlFor={id}>{label}</Label>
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
