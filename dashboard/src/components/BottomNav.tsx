import { ArrowRightLeft, BarChart3, HandCoins, Wallet } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { View } from './AppHeader'

interface Props {
  view: View
  onViewChange: (v: View) => void
}

/** Phones only. Pengaturan opens from the account icon in the header. */
const ITEMS: { value: View; label: string; Icon: typeof Wallet }[] = [
  { value: 'overview', label: 'Ringkasan', Icon: Wallet },
  { value: 'transactions', label: 'Transaksi', Icon: ArrowRightLeft },
  { value: 'debts', label: 'Utang', Icon: HandCoins },
  { value: 'reports', label: 'Laporan', Icon: BarChart3 }
]

export function BottomNav({ view, onViewChange }: Props) {
  return (
    <nav
      aria-label="Navigasi utama"
      className="fixed inset-x-0 bottom-0 z-40 border-t bg-card pb-[env(safe-area-inset-bottom)] sm:hidden"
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
                'flex min-h-15 flex-1 flex-col items-center justify-center gap-1.5 rounded-lg text-xs transition-colors select-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none focus-visible:ring-inset active:bg-muted',
                active ? 'font-semibold text-primary' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              <Icon className="size-5" strokeWidth={active ? 2.2 : 1.8} aria-hidden />
              <span className="leading-none">{label}</span>
            </button>
          )
        })}
      </div>
    </nav>
  )
}
