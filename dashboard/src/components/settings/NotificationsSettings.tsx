import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Send } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { api, humanMessage } from '@/lib/api'
import { halfHourTimes } from '@/lib/format'
import type { NotificationSettings, NotificationStatus } from '@/lib/types'
import { Field, InfoTip, SectionHeader } from './shared'

const TIMES = halfHourTimes().map(t => ({ value: t, label: `${t} WIB` }))
const PERIODS = [
  { value: 'today', label: 'Hari ini' },
  { value: 'yesterday', label: 'Kemarin' }
]
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => ({ value: String(i + 1), label: `Tanggal ${i + 1}` }))
const HOURS = Array.from({ length: 24 }, (_, h) => {
  const t = `${String(h).padStart(2, '0')}:00`
  return { value: t, label: `${t} WIB` }
})
const CHANNELS = [
  { value: 'slack', label: 'Slack' },
  { value: 'telegram', label: 'Telegram (segera)' }
]

interface Props {
  token: string
  value: NotificationSettings
  status: NotificationStatus
  onSaved: () => void
  onError: (err: unknown, title: string) => void
}

function ToggleRow({ title, description, checked, onChange, disabled }: { title: string; description: string; checked: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-4">
      <span className="flex items-center gap-1">
        <span className="text-sm font-medium">{title}</span>
        <InfoTip label={title}>{description}</InfoTip>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} aria-label={title} disabled={disabled} />
    </div>
  )
}

export function NotificationsSettings({ token, value, status, onSaved, onError }: Props) {
  const [draft, setDraft] = useState<NotificationSettings>(value)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<'save' | 'test' | 'monthly' | null>(null)

  useEffect(() => { setDraft(value) }, [value])

  const dirty = useMemo(() => JSON.stringify(draft) !== JSON.stringify(value), [draft, value])
  const set = (patch: Partial<NotificationSettings>) => { setError(null); setDraft(d => ({ ...d, ...patch })) }

  async function save() {
    setBusy('save')
    setError(null)
    try {
      const res = await api.saveNotifications(token, { ...draft, notify_target: draft.notify_target.trim().toUpperCase() })
      const daily = res.schedule.scheduled ? `Harian sekitar ${res.schedule.time} WIB.` : 'Laporan harian nonaktif.'
      const monthly = res.schedule.monthly?.scheduled ? ` Bulanan tiap tanggal ${res.schedule.monthly.day}, ${res.schedule.monthly.time} WIB.` : ''
      toast.success('Notifikasi disimpan', { description: daily + monthly })
      onSaved()
    } catch (err) {
      if (/INVALID_SETTINGS/.test(String((err as Error)?.message))) setError(humanMessage(err))
      else onError(err, 'Gagal menyimpan notifikasi')
    } finally {
      setBusy(null)
    }
  }

  async function sendTest() {
    setBusy('test')
    try {
      await api.sendTestReport(token)
      toast.success('Laporan terkirim', { description: 'Cek channel Slack tujuan.' })
    } catch (err) {
      const msg = String((err as Error)?.message)
      if (/NOTIFY_FAILED|INVALID_SETTINGS/.test(msg)) toast.error('Laporan tidak terkirim', { description: humanMessage(err) })
      else onError(err, 'Laporan tidak terkirim')
    } finally {
      setBusy(null)
    }
  }

  async function sendMonthlyTest() {
    setBusy('monthly')
    try {
      const res = await api.sendTestMonthlyReport(token)
      if (res.ai_error) toast.warning('Laporan bulanan terkirim tanpa review AI', { description: `Gemini: ${res.ai_error}.` })
      else toast.success('Laporan bulanan terkirim', { description: 'Cek channel Slack tujuan.' })
    } catch (err) {
      const msg = String((err as Error)?.message)
      if (/NOTIFY_FAILED|INVALID_SETTINGS/.test(msg)) toast.error('Laporan bulanan tidak terkirim', { description: humanMessage(err) })
      else onError(err, 'Laporan bulanan tidak terkirim')
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Notifikasi"
        description="Laporan harian, laporan bulanan dengan review AI, dan alert batas pengeluaran per kategori, dikirim ke channel pilihan."
      />

      {!status.gateway_configured && (
        <p role="status" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
          Script Property <span className="font-mono text-xs">GATEWAY_URL</span> belum diisi, jadi laporan belum bisa dikirim. Isi dengan URL Worker di Apps Script → Project Settings.
        </p>
      )}

      <Card>
        <CardContent className="grid gap-5">
          <ToggleRow
            title="Laporan harian"
            description="Ringkasan pengeluaran per kategori dan posisi anggaran bulan ini."
            checked={draft.report_enabled}
            onChange={v => set({ report_enabled: v })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="report-time" label="Jam kirim" tip="Dikirim dalam ±15 menit dari jam ini.">
              <Select items={TIMES} value={draft.report_time} onValueChange={v => set({ report_time: String(v) })} disabled={!draft.report_enabled}>
                <SelectTrigger id="report-time" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {TIMES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field id="report-day" label="Isi laporan" tip="Pilih Kemarin kalau laporan dikirim pagi hari.">
              <Select items={PERIODS} value={draft.report_day} onValueChange={v => set({ report_day: v as 'today' | 'yesterday' })} disabled={!draft.report_enabled}>
                <SelectTrigger id="report-day" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {PERIODS.map(p => <SelectItem key={p.value} value={p.value}>{p.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Separator />

          <ToggleRow
            title="Laporan bulanan"
            description="Dikirim tiap bulan untuk bulan sebelumnya: total, per kategori dibanding bulan lalu, anggaran, dan pengeluaran terbesar."
            checked={draft.monthly_enabled}
            onChange={v => set({ monthly_enabled: v })}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="monthly-day" label="Tanggal kirim" tip="Tanggal 1–28 supaya ada di setiap bulan.">
              <Select items={MONTH_DAYS} value={String(draft.monthly_day)} onValueChange={v => set({ monthly_day: Number(v) })} disabled={!draft.monthly_enabled}>
                <SelectTrigger id="monthly-day" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {MONTH_DAYS.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field id="monthly-time" label="Jam kirim" tip="Dikirim di dalam jam ini (bisa meleset sampai sekitar satu jam).">
              <Select items={HOURS} value={draft.monthly_time} onValueChange={v => set({ monthly_time: String(v) })} disabled={!draft.monthly_enabled}>
                <SelectTrigger id="monthly-time" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent className="max-h-72">
                  {HOURS.map(h => <SelectItem key={h.value} value={h.value}>{h.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <ToggleRow
            title="Review & saran AI"
            description="Gemini menulis ringkasan dan maksimal 3 saran dari angka laporan. Yang dikirim ke AI hanya total per kategori dan anggaran, tanpa deskripsi transaksi atau rekening."
            checked={draft.monthly_ai}
            onChange={v => set({ monthly_ai: v })}
            disabled={!draft.monthly_enabled}
          />

          <Separator />

          <ToggleRow
            title="Alert batas harian"
            description="Dikirim saat pengeluaran satu kategori hari itu melewati batasnya. Atur batas di Pengaturan → Kategori."
            checked={draft.alerts_enabled}
            onChange={v => set({ alerts_enabled: v })}
          />

          <Separator />

          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="notify-channel" label="Kirim ke">
              <Select items={CHANNELS} value={draft.notify_channel} onValueChange={v => set({ notify_channel: v as 'slack' })}>
                <SelectTrigger id="notify-channel" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CHANNELS.map(c => <SelectItem key={c.value} value={c.value} disabled={c.value !== 'slack'}>{c.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>
            <Field
              id="notify-target"
              label="ID channel Slack"
              tip="Klik nama channel di Slack → ID ada di paling bawah (C…). Bot harus sudah diundang ke channel itu."
            >
              <Input
                id="notify-target"
                value={draft.notify_target}
                onChange={e => set({ notify_target: e.target.value.trim() })}
                placeholder="C0123ABCD"
                className="font-mono uppercase"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={21}
              />
            </Field>
          </div>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="space-y-0.5 text-xs text-muted-foreground">
              <p>{status.trigger_installed ? `Harian: setiap hari sekitar ${value.report_time} WIB.` : 'Laporan harian belum terjadwal.'}</p>
              <p>{status.monthly_trigger_installed ? `Bulanan: tanggal ${value.monthly_day}, ${value.monthly_time} WIB.` : 'Laporan bulanan belum terjadwal.'}</p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:justify-end">
              <Button variant="outline" onClick={sendMonthlyTest} disabled={busy !== null || dirty || !value.notify_target}>
                <CalendarDays />
                {busy === 'monthly' ? 'Menyusun…' : 'Kirim laporan bulanan'}
              </Button>
              <Button variant="outline" onClick={sendTest} disabled={busy !== null || dirty || !value.notify_target}>
                <Send />
                {busy === 'test' ? 'Mengirim…' : 'Kirim laporan harian'}
              </Button>
              <Button onClick={save} disabled={busy !== null || !dirty}>
                {busy === 'save' ? 'Menyimpan…' : dirty ? 'Simpan' : 'Tersimpan'}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
