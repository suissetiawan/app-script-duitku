import { useEffect, useState } from 'react'
import { LogOut, Monitor, Moon, Settings, Sun, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { NumiLogo } from '@/components/brand'
import { formatHeaderStatus } from '@/lib/format'
import { APP_VERSION } from '@/lib/version'
import type { ThemePref } from '@/lib/theme'

export type View = 'overview' | 'debts' | 'reports' | 'settings'

interface Props {
  env: 'production' | 'staging'
  view: View
  onViewChange: (v: View) => void
  theme: ThemePref
  onThemeChange: (t: ThemePref) => void
  onLogout: () => void
}

function HeaderClockPill() {
  const [status, setStatus] = useState(() => formatHeaderStatus())

  useEffect(() => {
    const id = setInterval(() => setStatus(formatHeaderStatus()), 15_000)
    return () => clearInterval(id)
  }, [])

  return (
    <div
      aria-label={`${status.date}, ${status.time}`}
      className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-card px-2.5 py-1 text-[11px] font-medium whitespace-nowrap tabular-nums shadow-2xs sm:px-3 sm:text-xs"
    >
      <span className="text-muted-foreground">{status.date}</span>
      <span aria-hidden className="size-1 rounded-full bg-brand-peach" />
      <span className="text-foreground">{status.clock}</span>
      <span className="hidden text-muted-foreground sm:inline">WIB</span>
    </div>
  )
}

export function AppHeader(p: Props) {
  return (
    <header className="shrink-0 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80 sm:sticky sm:top-0 sm:z-30">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-2 px-4 sm:gap-3 sm:px-6">
        <div className="flex min-w-0 items-center gap-4">
          <div className="flex items-center gap-2">
            <NumiLogo className="text-xl" />
            {p.env === 'staging' && (
              <Badge variant="outline" className="border-warning/60 text-warning">Staging</Badge>
            )}
          </div>
          <Tabs value={p.view} onValueChange={v => p.onViewChange(v as View)} className="hidden sm:flex">
            <TabsList>
              <TabsTrigger value="overview">Ringkasan</TabsTrigger>
              <TabsTrigger value="debts">Utang</TabsTrigger>
              <TabsTrigger value="reports">Laporan</TabsTrigger>
              <TabsTrigger value="settings">Pengaturan</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <HeaderClockPill />
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Menu akun" />}>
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
