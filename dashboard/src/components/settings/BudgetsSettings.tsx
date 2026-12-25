import { useCallback, useEffect, useState } from 'react'
import { Copy } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { api } from '@/lib/api'
import { digitsOnly as digits, groupDigits as grouped, isCustomPayday, periodForDate, shiftMonth } from '@/lib/format'
import { RupiahText } from '@/components/RupiahText'
import { isActive, type Account, type Category, type PeriodConfig } from '@/lib/types'
import { MonthPicker } from '../MonthPicker'
import { SectionHeader } from './shared'

interface Props {
  token: string
  categories: Category[]
  accounts: Account[]
  period?: PeriodConfig
  onSaved: () => Promise<void>
  onError: (err: unknown, title: string) => void
}

export function BudgetsSettings({ token, categories, accounts, period, onSaved, onError }: Props) {
  const [month, setMonth] = useState(() => periodForDate(new Date(), period))
  const payday = isCustomPayday(period)
  const [values, setValues] = useState<Record<string, string>>({})
  const [saved, setSaved] = useState<Record<string, string>>({})
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [copying, setCopying] = useState(false)
  // Unsaved account choices only; the saved one lives on the category.
  const [homes, setHomes] = useState<Record<string, string>>({})
  const expense = categories.filter(c => c.category_type === 'expense' && isActive(c.is_active))
  const savedHome = (c: Category) => (accounts.some(a => a.account_id === c.budget_account_id) ? c.budget_account_id ?? '' : '')
  const homeOf = (c: Category) => homes[c.category_id] ?? savedHome(c)
  // An inactive account stays selectable only where it is already in use.
  const accountItems = (c: Category) => [
    { value: '', label: 'Tanpa rekening' },
    ...accounts
      .filter(a => isActive(a.is_active) || a.account_id === savedHome(c))
      .map(a => ({ value: a.account_id, label: a.account_name }))
  ]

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
  const moved = expense.filter(c => homeOf(c) !== savedHome(c))
  const changes = dirty.length + moved.length
  const total = expense.reduce((s, c) => s + (parseInt(values[c.category_id] || '0', 10) || 0), 0)

  async function saveAll() {
    setBusy(true)
    try {
      for (const c of dirty) {
        await api.saveBudget(token, month, c.category_id, parseInt(values[c.category_id] || '0', 10) || 0)
      }
      for (const c of moved) {
        await api.saveCategory(token, { ...c, budget_account_id: homeOf(c) })
      }
      if (moved.length) {
        await onSaved()
        setHomes({})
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
        description="Rencana pengeluaran per kategori. Kosongkan atau isi 0 kalau tidak dianggarkan. Pilihan rekening berlaku untuk semua periode."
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
              <li key={c.category_id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-(--card-spacing) py-2.5 sm:flex-nowrap">
                <label htmlFor={`bgt-${c.category_id}`} className="w-full min-w-0 truncate text-sm sm:w-auto sm:flex-1">{c.category_name}</label>
                <Select
                  items={accountItems(c)}
                  value={homeOf(c)}
                  onValueChange={v => setHomes(h => ({ ...h, [c.category_id]: String(v ?? '') }))}
                >
                  <SelectTrigger aria-label={`Rekening untuk ${c.category_name}`} className="min-w-0 flex-1 data-[size=default]:h-11 sm:w-44 sm:flex-none">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {accountItems(c).map(a => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                  </SelectContent>
                </Select>
                <div className="relative w-36 shrink-0 sm:w-40">
                  <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">Rp</span>
                  <Input
                    id={`bgt-${c.category_id}`}
                    inputMode="numeric"
                    className="h-11 pl-8 text-right tabular-nums sm:h-8"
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
        <Button onClick={saveAll} disabled={busy || changes === 0}>
          {busy ? 'Menyimpan…' : changes ? `Simpan ${changes} perubahan` : 'Tersimpan'}
        </Button>
      </div>
    </div>
  )
}
