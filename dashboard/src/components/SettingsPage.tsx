import { useCallback, useEffect, useState, type MutableRefObject } from 'react'
import { LoadError } from '@/components/LoadError'
import { PageHeading } from '@/components/PageHeading'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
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
  const { data, failed, reload } = usePageData<Settings>({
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
    <div className="min-w-0 space-y-4 sm:space-y-5">
      <PageHeading
        title="Pengaturan"
        action={(
          // Phones: every section in one list, instead of tabs that run off the screen.
          <Select items={SECTIONS} value={section} onValueChange={v => setSection(v as SettingsSection)}>
            <SelectTrigger aria-label="Bagian pengaturan" className="w-40 bg-card sm:hidden"><SelectValue /></SelectTrigger>
            <SelectContent>
              {SECTIONS.map(s => <SelectItem key={s.value} value={s.value}>{s.label}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
      />
      <Tabs value={section} onValueChange={v => setSection(v as SettingsSection)} className="hidden sm:flex">
        <TabsList>
          {SECTIONS.map(s => <TabsTrigger key={s.value} value={s.value}>{s.label}</TabsTrigger>)}
        </TabsList>
      </Tabs>

      {section === 'appearance' ? (
        <AppearanceSettings theme={theme} onChange={onThemeChange} />
      ) : section === 'security' ? (
        <SecuritySettings token={token} onTokenChange={onTokenChange} onError={onError} />
      ) : failed ? (
        <LoadError onRetry={() => void load()} />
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
