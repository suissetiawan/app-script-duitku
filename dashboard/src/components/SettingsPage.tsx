import { useCallback, useEffect, useState, type MutableRefObject } from 'react'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { api } from '@/lib/api'
import type { ThemePref } from '@/lib/theme'
import { usePageData } from '@/lib/usePageData'
import type { PeriodConfig, Settings } from '@/lib/types'
import { AccountsSettings } from './settings/AccountsSettings'
import { AppearanceSettings } from './settings/AppearanceSettings'
import { BudgetsSettings } from './settings/BudgetsSettings'
import { CategoriesSettings } from './settings/CategoriesSettings'
import { NotificationsSettings } from './settings/NotificationsSettings'
import { PeriodSettings } from './settings/PeriodSettings'
import { SecuritySettings } from './settings/SecuritySettings'
import { SystemSettings } from './settings/SystemSettings'

export type SettingsSection = 'accounts' | 'categories' | 'period' | 'budgets' | 'notifications' | 'security' | 'appearance' | 'system'
const SECTIONS: { value: SettingsSection; label: string }[] = [
  { value: 'accounts', label: 'Rekening' },
  { value: 'categories', label: 'Kategori' },
  { value: 'period', label: 'Periode' },
  { value: 'budgets', label: 'Anggaran' },
  { value: 'notifications', label: 'Notifikasi' },
  { value: 'security', label: 'Keamanan' },
  { value: 'appearance', label: 'Tampilan' },
  { value: 'system', label: 'Sistem' }
]

interface Props {
  initialSection?: SettingsSection
  token: string
  onTokenChange: (t: string) => void
  theme: ThemePref
  onThemeChange: (t: ThemePref) => void
  onPeriodSaved?: (next: PeriodConfig) => void
  refreshRef?: MutableRefObject<(() => Promise<void>) | null>
  onError: (err: unknown, title: string) => void
}

export function SettingsPage({ initialSection = 'accounts', token, onTokenChange, theme, onThemeChange, onPeriodSaved, refreshRef, onError }: Props) {
  const [section, setSection] = useState<SettingsSection>(initialSection)
  const { data, reload } = usePageData<Settings>({
    key: 'settings:all',
    fetch: () => api.settings(token),
    onError: err => onError(err, 'Gagal memuat pengaturan')
  })
  const load = useCallback(() => reload(), [reload])

  useEffect(() => {
    if (refreshRef) refreshRef.current = load
    return () => { if (refreshRef) refreshRef.current = null }
  }, [refreshRef, load])

  return (
    <div className="min-w-0 space-y-6">
      <Tabs value={section} onValueChange={v => setSection(v as SettingsSection)} className="w-full min-w-0">
        {/* Horizontal-only scroll on narrow phones; never pan or bounce vertically */}
        <div className="-mx-4 overflow-x-auto overflow-y-hidden overscroll-x-contain overscroll-y-none touch-pan-x px-4 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden sm:mx-0 sm:px-0">
          <TabsList>
            {SECTIONS.map(s => <TabsTrigger key={s.value} value={s.value}>{s.label}</TabsTrigger>)}
          </TabsList>
        </div>
      </Tabs>

      {section === 'appearance' ? (
        <AppearanceSettings theme={theme} onChange={onThemeChange} />
      ) : section === 'security' ? (
        <SecuritySettings token={token} onTokenChange={onTokenChange} onError={onError} />
      ) : !data ? (
        <div className="space-y-3">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}</div>
      ) : section === 'accounts' ? (
        <AccountsSettings token={token} accounts={data.accounts} onSaved={load} onError={onError} />
      ) : section === 'categories' ? (
        <CategoriesSettings token={token} categories={data.categories} onSaved={load} onError={onError} />
      ) : section === 'period' ? (
        <PeriodSettings
          token={token}
          value={data.period ?? { mode: 'monthly', payday_day: 25 }}
          onSaved={next => { onPeriodSaved?.(next); load() }}
          onError={onError}
        />
      ) : section === 'budgets' ? (
        <BudgetsSettings token={token} categories={data.categories} accounts={data.accounts} period={data.period} onSaved={load} onError={onError} />
      ) : section === 'notifications' ? (
        <NotificationsSettings token={token} value={data.notifications} status={data.notification_status} onSaved={load} onError={onError} />
      ) : (
        <SystemSettings env={data.env} config={data.config} />
      )}
    </div>
  )
}
