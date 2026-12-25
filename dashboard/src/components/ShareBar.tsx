import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** One hue, strongest for the largest part, so the bar stays calm. */
const SEGMENTS = ['bg-primary', 'bg-primary/60', 'bg-primary/35', 'bg-foreground/15']

export interface SharePart { id: string; name: string; pct: number; mark?: ReactNode; value: ReactNode }

/** Parts of a whole as one stacked bar with its legend, largest first. */
export function ShareBar({ parts }: { parts: SharePart[] }) {
  const tone = (i: number) => SEGMENTS[Math.min(i, SEGMENTS.length - 1)]
  return (
    <div className="space-y-4">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
        {parts.map((p, i) => p.pct > 0 && <span key={p.id} style={{ flexGrow: p.pct }} className={cn('basis-0', tone(i))} />)}
      </div>
      <ul className="space-y-2">
        {parts.map((p, i) => (
          <li key={p.id} className="flex items-center gap-2 text-sm">
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', tone(i))} />
            <span className="truncate">{p.name}</span>
            {p.mark}
            <span className="ml-auto shrink-0 tabular-nums">{p.value}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
