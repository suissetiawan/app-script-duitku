import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { api, humanMessage } from '@/lib/api'
import { isCustomPayday, monthLabel, periodForDate, periodRange, shortRange } from '@/lib/format'
import type { PeriodConfig, PeriodMode } from '@/lib/types'
import { Field, SectionHeader } from './shared'

const MODES: { value: PeriodMode; label: string }[] = [
  { value: 'monthly', label: 'Bulanan (tgl 1–akhir)' },
  { value: 'payday', label: 'Tanggal gajian' }
]

const PAYDAY_DAYS = Array.from({ length: 31 }, (_, i) => ({
  value: String(i + 1),
  label: `Tanggal ${i + 1}`
}))

interface Props {
  token: string
  value: PeriodConfig
  onSaved: (next: PeriodConfig) => void
  onError: (err: unknown, title: string) => void
}

export function PeriodSettings({ token, value, onSaved, onError }: Props) {
  const [draft, setDraft] = useState<PeriodConfig>(value)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => { setDraft(value) }, [value])

  const dirty = useMemo(
    () => draft.mode !== value.mode || draft.payday_day !== value.payday_day,
    [draft, value]
  )

  const previewPeriod = useMemo(() => periodForDate(new Date(), draft), [draft])
  const previewRange = useMemo(() => periodRange(previewPeriod, draft), [previewPeriod, draft])

  async function save() {
    setBusy(true)
    setError(null)
    try {
      const saved = await api.savePeriod(token, draft)
      const desc = isCustomPayday(saved)
        ? `Mulai setiap tanggal ${saved.payday_day}.`
        : 'Mengikuti bulan kalender.'
      toast.success('Periode disimpan', { description: desc })
      onSaved(saved)
    } catch (err) {
      if (/INVALID_SETTINGS/.test(String((err as Error)?.message))) setError(humanMessage(err))
      else onError(err, 'Gagal menyimpan periode')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Periode"
        description="Atur apakah ringkasan, anggaran, laporan, dan /numi mengikuti bulan kalender atau siklus tanggal gajianmu."
      />
      <Card>
        <CardContent className="grid gap-5">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="period-mode" label="Mode periode">
              <Select
                items={MODES}
                value={draft.mode}
                onValueChange={v => { setError(null); setDraft(d => ({ ...d, mode: v as PeriodMode })) }}
              >
                <SelectTrigger id="period-mode" className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {MODES.map(m => <SelectItem key={m.value} value={m.value}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </Field>

            {draft.mode === 'payday' && (
              <Field
                id="payday-day"
                label="Tanggal gajian"
                tip="Periode dinamai sesuai bulan berakhirnya. Contoh: tanggal 25 berarti periode Desember mencakup 25 Nov–24 Des."
              >
                <Select
                  items={PAYDAY_DAYS}
                  value={String(draft.payday_day)}
                  onValueChange={v => { setError(null); setDraft(d => ({ ...d, payday_day: Number(v) })) }}
                >
                  <SelectTrigger id="payday-day" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent className="max-h-72">
                    {PAYDAY_DAYS.map(d => <SelectItem key={d.value} value={d.value}>{d.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </Field>
            )}
          </div>

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-muted-foreground tabular-nums capitalize">
              {monthLabel(previewPeriod)} · {shortRange(previewRange.from, previewRange.to)}
            </p>
            <Button onClick={save} disabled={busy || !dirty}>
              {busy ? 'Menyimpan…' : dirty ? 'Simpan' : 'Tersimpan'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
