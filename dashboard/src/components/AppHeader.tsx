import { LogOut, RefreshCw, User } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import { MonthPicker } from './MonthPicker'

interface Props {
  env: 'production' | 'staging'
  month: string
  onMonthChange: (m: string) => void
  onRefresh: () => void
  refreshing: boolean
  onLogout: () => void
}

export function AppHeader({ env, month, onMonthChange, onRefresh, refreshing, onLogout }: Props) {
  return (
    <header className="sticky top-0 z-30 border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate text-sm font-semibold tracking-tight">Suis Finance</span>
          {env === 'staging' && <Badge variant="outline" className="border-amber-500/40 text-amber-700 dark:text-amber-400">Staging</Badge>}
        </div>

        <div className="hidden sm:block">
          <MonthPicker value={month} onChange={onMonthChange} />
        </div>

        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label="Muat ulang" onClick={onRefresh} disabled={refreshing}>
            <RefreshCw className={cn(refreshing && 'animate-spin')} />
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon" aria-label="Akun" />}>
              <User />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuLabel>Pemilik</DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={onLogout}>
                <LogOut />
                Keluar
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      <div className="flex justify-center border-t px-4 py-2 sm:hidden">
        <MonthPicker value={month} onChange={onMonthChange} />
      </div>
    </header>
  )
}
