import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import type { ConfigItem } from '@/lib/types'
import { InfoTip, SectionHeader } from './shared'

const STATUS: Record<ConfigItem['status'], { label: string; className: string }> = {
  OK: { label: 'Terisi', className: 'border-success/40 text-success' },
  DEFAULT: { label: 'Bawaan', className: '' },
  MISSING: { label: 'Kosong', className: 'border-destructive/40 text-destructive' }
}

export function SystemSettings({ env, config }: { env: string; config: ConfigItem[] }) {
  return (
    <div className="space-y-4">
      <SectionHeader
        title="Sistem"
        description="Status Script Properties. Nilai rahasia tidak pernah ditampilkan; ubah di Apps Script → Project Settings."
      />
      <Card className="py-0">
        <div className="flex items-center justify-between px-(--card-spacing) py-3 text-sm">
          <span className="text-muted-foreground">Environment</span>
          <span className="font-medium capitalize">{env}</span>
        </div>
        <ul className="divide-y border-t">
          {config.map(c => (
            <li key={c.name} className="flex items-center justify-between gap-3 px-(--card-spacing) py-2.5">
              <div className="flex min-w-0 items-center gap-1">
                <p className="truncate font-mono text-xs">{c.name}{!c.required && <span className="ml-1 font-sans text-muted-foreground">(opsional)</span>}</p>
                {c.description && <InfoTip label={c.name}>{c.description}</InfoTip>}
              </div>
              <Badge variant="outline" className={STATUS[c.status].className}>{STATUS[c.status].label}</Badge>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  )
}
