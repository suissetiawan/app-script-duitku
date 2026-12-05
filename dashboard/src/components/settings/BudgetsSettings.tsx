import { useCallback, useEffect, useState } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { digitsOnly as digits, groupDigits as grouped, isCustomPayday, periodForDate, shiftMonth } from '@/lib/format'
import { RupiahText } from '@/components/RupiahText'
import { isActive, type Category, type PeriodConfig } from '@/lib/types'
import { MonthPicker } from '../MonthPicker'
import { SectionHeader } from './shared'


interface Props {
  token: string
  categories: Category[]
  period?: PeriodConfig
  onError: (err: unknown, title: string) => void
}

export function BudgetsSettings({ token, categories, period, onError }: Props) {
  const [month, setMonth] = useState(() => periodForDate(new Date(), period))
  const payday = isCustomPayday(period)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copying, setCopying] = useState(false)
  const expense = categories.filter(c => c.category_type === 'expense' && isActive(c.is_active))

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const rows = await api.budgets(token, month)
      const map: Record<string, string> = {}
      rows.forEach(b => { map[b.category_id] = String(b.planned_amount ?? '') })
      setValues(map)
      setSaved(map)
    } catch (err) {
      onError(err, 'Gagal memuat anggaran')
    } finally {
      setLoading(false)
    }
  }, [token, month, onError])

  useEffect(() => { load() }, [load])

  const dirty = expense.filter(c => (values[c.category_id] ?? '') !== (saved[c.category_id] ?? ''))
  const total = expense.reduce((s, c) => s + (parseInt(values[c.category_id] || '0', 10) || 0), 0)

  async function saveAll() {
    setBusy(true)
    try {
      for (const c of dirty) {
        await api.saveBudget(token, month, c.category_id, parseInt(values[c.category_id] || '0', 10) || 0)
      }
      toast.success('Anggaran disimpan')
      await load()
    } catch (err) {
      onError(err, 'Gagal menyimpan anggaran')
    } finally {
      setBusy(false)
    }
  }

  async function copyFromPrevious() {
    setCopying(true)
    try {
      const prev = shiftMonth(month, -1)
      const rows = await api.budgets(token, prev)
      const nonZero = rows.filter(b => Number(b.planned_amount) > 0)
      if (!nonZero.length) {
        toast.info('Periode sebelumnya belum punya anggaran')
        return
      }
      setValues(curr => {
        const next = { ...curr }
        nonZero.forEach(b => { next[b.category_id] = String(b.planned_amount) })
        return next
      })
      toast.success('Anggaran periode lalu disalin', { description: 'Cek kembali lalu klik Simpan.' })
    } catch (err) {
      onError(err, 'Gagal menyalin anggaran')
    } finally {
      setCopying(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title={payday ? 'Anggaran periode' : 'Anggaran bulanan'}
        description="Rencana pengeluaran per kategori. Kosongkan atau isi 0 kalau tidak dianggarkan."
        action={<MonthPicker value={month} onChange={setMonth} period={period} />}
      />
      <Card className="py-0">
        {loading ? (
          <div className="space-y-3 p-4">{Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-9 w-full" />)}</div>
        ) : expense.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Belum ada kategori pengeluaran.</p>
        ) : (
          <ul className="divide-y">
            {expense.map(c => (
              <li key={c.category_id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                <label htmlFor={`bgt-${c.category_id}`} className="min-w-0 truncate text-sm">{c.category_name}</label>
                <div className="relative w-36 shrink-0 sm:w-40">
                  <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">Rp</span>
                  <Input
                    id={`bgt-${c.category_id}`}
                    inputMode="numeric"
                    className="pl-8 text-right tabular-nums"
                    placeholder="0"
                    value={grouped(values[c.category_id] ?? '')}
                    onChange={e => setValues(v => ({ ...v, [c.category_id]: digits(e.target.value) }))}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <p className="text-sm text-muted-foreground tabular-nums">Total <RupiahText amount={total} /></p>
          <Button type="button" variant="outline" size="sm" onClick={copyFromPrevious} disabled={loading || busy || copying}>
            <Copy />
            {copying ? 'Menyalin…' : 'Salin periode lalu'}
          </Button>
        </div>
        <Button onClick={saveAll} disabled={busy || dirty.length === 0}>
          {busy ? 'Menyimpan…' : dirty.length ? `Simpan ${dirty.length} perubahan` : 'Tersimpan'}
        </Button>
      </div>
    </div>
  )
}
