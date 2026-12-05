import { LogOut, Monitor, Moon, RefreshCw, Settings, Sun, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { NumiLogo } from '@/components/brand'
import { cn } from '@/lib/utils'
import type { ThemePref } from '@/lib/theme'
import type { PeriodConfig } from '@/lib/types'
import { MonthPicker } from './MonthPicker'

export type View = 'overview' | 'reports' | 'settings'

interface Props {
  env: 'production' | 'staging'
  view: View
  onViewChange: (v: View) => void
  month: string
  onMonthChange: (m: string) => void
  period?: PeriodConfig
  onRefresh: () => void
  refreshing: boolean
  theme: ThemePref
  onThemeChange: (t: ThemePref) => void
  onLogout: () => void
}

export function AppHeader(p: Props) {
  return (
    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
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
              <TabsTrigger value="reports">Laporan</TabsTrigger>
              <TabsTrigger value="settings">Pengaturan</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {p.view === 'overview' && (
          <div className="hidden md:block">
            <MonthPicker value={p.month} onChange={p.onMonthChange} period={p.period} />
          </div>
        )}

        <div className="flex items-center gap-1">
          {p.view === 'overview' && (
            <Button variant="ghost" size="icon" aria-label="Muat ulang" onClick={p.onRefresh} disabled={p.refreshing}>
              <RefreshCw className={cn(p.refreshing && 'animate-spin')} />
            </Button>
          )}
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
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Mobile: section switch + month picker get their own row */}
      <div className="flex flex-col items-center gap-2 border-t px-4 py-2 sm:hidden">
        <Tabs value={p.view} onValueChange={v => p.onViewChange(v as View)} className="w-full">
          <TabsList className="w-full">
            <TabsTrigger value="overview">Ringkasan</TabsTrigger>
            <TabsTrigger value="reports">Laporan</TabsTrigger>
            <TabsTrigger value="settings">Pengaturan</TabsTrigger>
          </TabsList>
        </Tabs>
        {p.view === 'overview' && <MonthPicker value={p.month} onChange={p.onMonthChange} period={p.period} />}
      </div>
      {p.view === 'overview' && (
        <div className="hidden justify-center border-t px-4 py-2 sm:flex md:hidden">
          <MonthPicker value={p.month} onChange={p.onMonthChange} period={p.period} />
        </div>
      )}
    </header>
  )
}
