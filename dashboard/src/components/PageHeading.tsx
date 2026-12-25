import type { ReactNode } from 'react'
import { InfoTip } from '@/components/settings/shared'

/** The one title of a page, with its main control on the same row. */
export function PageHeading({ title, subtitle, info, action }: { title: string; subtitle?: string; info?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-2 sm:pb-2">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5">
          <h1 className="truncate text-base font-semibold tracking-tight sm:text-2xl">{title}</h1>
          {info && <InfoTip label={title}>{info}</InfoTip>}
        </div>
        {subtitle && <p className="mt-1 hidden text-sm text-muted-foreground lg:block">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}
