import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { ConfigItem } from '@/lib/types'
import { InfoTip, SectionHeader } from './shared'

const STATUS: Record<ConfigItem['status'], string> = {
  OK: 'Terisi',
  DEFAULT: 'Bawaan',
  MISSING: 'Kosong'
}

export function SystemSettings({ env, config }: { env: string; config: ConfigItem[] }) {
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Sistem"
        description="Status Script Properties. Nilai rahasia tidak pernah ditampilkan; ubah di Apps Script → Project Settings."
      />
      <Card className="gap-0 py-0">
        <div className="flex items-center justify-between px-(--card-spacing) py-3 text-sm">
          <span className="text-muted-foreground">Environment</span>
          <span className="font-medium capitalize">{env}</span>
        </div>
        <ul className="divide-y border-t">
          {config.map(c => (
            <li key={c.name} className="flex items-center justify-between gap-3 px-(--card-spacing) py-2.5">
              <div className="flex min-w-0 items-center gap-1">
                <p className="truncate font-mono text-xs">{c.name}</p>
                {c.description && <InfoTip label={c.name}>{c.description}{!c.required && ' Opsional.'}</InfoTip>}
              </div>
              <span className={cn('shrink-0 text-xs', c.status === 'MISSING' && c.required ? 'text-destructive' : 'text-muted-foreground')}>{STATUS[c.status]}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
