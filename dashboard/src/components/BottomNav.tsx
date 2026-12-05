import { BarChart3, HandCoins, Settings, Wallet } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { View } from './AppHeader'

interface Props {
  view: View
  onViewChange: (v: View) => void
}

const ITEMS: { value: View; label: string; Icon: typeof Wallet }[] = [
  { value: 'overview', label: 'Ringkasan', Icon: Wallet },
  { value: 'debts', label: 'Utang', Icon: HandCoins },
  { value: 'reports', label: 'Laporan', Icon: BarChart3 },
  { value: 'settings', label: 'Pengaturan', Icon: Settings }
]

export function BottomNav({ view, onViewChange }: Props) {
  return (
    <nav
      aria-label="Navigasi utama"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur supports-[backdrop-filter]:bg-background/85 sm:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around px-2">
        {ITEMS.map(({ value, label, Icon }) => {
          const active = view === value
          return (
            <button
              key={value}
              type="button"
              onClick={() => onViewChange(value)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'flex min-h-15 flex-1 flex-col items-center justify-center gap-1 py-2 text-xs font-medium transition-colors select-none active:scale-95',
                active ? 'text-primary' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <span
                className={cn(
                  'inline-flex h-7 w-12 items-center justify-center rounded-full transition-colors',
                  active && 'bg-primary/12'
                )}
              >
                <Icon className="size-6" strokeWidth={active ? 2.2 : 1.9} />
              </span>
              <span className="leading-none">{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
