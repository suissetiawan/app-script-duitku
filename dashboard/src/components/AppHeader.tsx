import { LogOut, Monitor, Moon, Settings, Sun, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { NumiLogo } from '@/components/brand'
import { cn } from '@/lib/utils'
import { APP_VERSION } from '@/lib/version'
import type { ThemePref } from '@/lib/theme'

export type View = 'overview' | 'transactions' | 'debts' | 'reports' | 'settings'

interface Props {
  env: 'production' | 'staging'
  view: View
  onViewChange: (v: View) => void
  theme: ThemePref
  onThemeChange: (t: ThemePref) => void
  onLogout: () => void
}

const NAV: { value: View; label: string }[] = [
  { value: 'overview', label: 'Ringkasan' },
  { value: 'transactions', label: 'Transaksi' },
  { value: 'debts', label: 'Utang' },
  { value: 'reports', label: 'Laporan' },
  { value: 'settings', label: 'Pengaturan' }
]

export function AppHeader(p: Props) {
  return (
    <header className="shrink-0 border-b bg-background sm:sticky sm:top-0 sm:z-30">
      <div className="mx-auto flex h-14 max-w-7xl items-center gap-2 px-4 sm:h-16 sm:gap-8 sm:px-6">
        <div className="flex items-center gap-2">
          <NumiLogo className="text-2xl" />
          {p.env === 'staging' && <Badge variant="outline" className="text-muted-foreground">Staging</Badge>}
        </div>
        <nav aria-label="Navigasi utama" className="hidden items-center gap-1 sm:flex">
          {NAV.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              onClick={() => p.onViewChange(value)}
              aria-current={p.view === value ? 'page' : undefined}
              className={cn(
                'h-9 rounded-lg px-3 text-sm transition-colors focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:bg-muted',
                p.view === value ? 'bg-muted font-semibold text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="ml-auto">
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" aria-label="Menu akun" className={cn('size-11 rounded-full p-0 sm:size-10', p.view === 'settings' && 'bg-muted sm:bg-transparent')} />}>
              <User />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52">
              <DropdownMenuGroup>
                <DropdownMenuLabel>Tampilan</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={p.theme} onValueChange={v => p.onThemeChange(v as ThemePref)}>
                  <DropdownMenuRadioItem value="light"><Sun />Terang</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="dark"><Moon />Gelap</DropdownMenuRadioItem>
                  <DropdownMenuRadioItem value="system"><Monitor />Ikuti sistem</DropdownMenuRadioItem>
                </DropdownMenuRadioGroup>
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => p.onViewChange('settings')}>
                <Settings />
                Pengaturan
              </DropdownMenuItem>
              <DropdownMenuItem onClick={p.onLogout}>
                <LogOut />
                Keluar
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <div className="px-2 py-1.5 text-xs text-muted-foreground" aria-label={`Versi ${APP_VERSION}`}>
                Numi {APP_VERSION}
              </div>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
