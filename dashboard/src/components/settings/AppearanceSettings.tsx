import { Monitor, Moon, Sun } from 'lucide-react'
import { Card } from '@/components/ui/card'
import { cn } from '@/lib/utils'
import type { ThemePref } from '@/lib/theme'
import { SectionHeader } from './shared'

const OPTIONS: { value: ThemePref; label: string; icon: typeof Sun }[] = [
  { value: 'light', label: 'Terang', icon: Sun },
  { value: 'dark', label: 'Gelap', icon: Moon },
  { value: 'system', label: 'Ikuti sistem', icon: Monitor }
]

export function AppearanceSettings({ theme, onChange }: { theme: ThemePref; onChange: (t: ThemePref) => void }) {
  return (
    <div className="space-y-4">
      <SectionHeader title="Tampilan" description="Disimpan di browser ini." />
      <div role="radiogroup" aria-label="Tema" className="grid grid-cols-3 gap-3 sm:max-w-md">
        {OPTIONS.map(o => {
          const selected = theme === o.value
          return (
            <Card
              key={o.value}
              role="radio"
              aria-checked={selected}
              tabIndex={0}
              onClick={() => onChange(o.value)}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onChange(o.value) } }}
              className={cn(
                'cursor-pointer items-center gap-2 py-4 text-center outline-none transition-colors hover:bg-muted/50 focus-visible:ring-3 focus-visible:ring-ring/50',
                selected && 'ring-2 ring-primary'
              )}
            >
              <o.icon className="size-5" aria-hidden />
              <span className="text-sm">{o.label}</span>
            </Card>
          )
        })}
      </div>
    </div>
  )
}
