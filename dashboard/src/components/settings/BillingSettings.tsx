import { useState } from 'react'
import { api } from '@/lib/api'
import { digitsOnly, formatRupiah, groupDigits } from '@/lib/format'
import type { Account, Transaction } from '@/lib/types'
import { Button } from '../ui/button'
import { Input } from '../ui/input'
import { Switch } from '../ui/switch'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../ui/select'
import { Field, SwitchRow } from './shared'

interface Props {
  token: string
  draft: Partial<Account>
  set: (patch: Partial<Account>) => void
  onError: (error: unknown, title: string) => void
}

export function BillingSettings({ token, draft, set, onError }: Props) {
  const [items, setItems] = useState<Transaction[]>()
  const [loading, setLoading] = useState(false)
  const check = draft.statement_check
  const plans = draft.installments || []
  const options = items?.filter(t => !plans.some(p => p.transaction_id === t.transaction_id))
    .map(t => ({ value: t.transaction_id, label: [t.date, t.description, formatRupiah(t.amount)].join(' · ') }))

  async function load() {
    if (!draft.account_id) return
    setLoading(true)
    try {
      setItems((await api.cardPurchases(token, draft.account_id)).items)
    } catch (error) {
      onError(error, 'Pembelian belum bisa dimuat')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-w-0 space-y-3">
      <SwitchRow title="Cocokkan tagihan" tip="Nominal dari bank menggantikan perhitungan hingga tanggal cetak ini. Transaksi setelahnya tetap dihitung.">
        <Switch aria-label="Cocokkan tagihan" checked={!!check} onCheckedChange={on => set({
          statement_check: on ? { date: '', amount: null, includePayments: false } : ''
        })} />
      </SwitchRow>
      {check && (
        <>
          <Field id="check-date" label="Tanggal cetak bank">
            <Input id="check-date" type="date" required value={check.date}
              onChange={e => set({ statement_check: { ...check, date: e.target.value } })} />
          </Field>
          <Field id="check-amount" label="Tagihan bank">
            <Input id="check-amount" inputMode="numeric" required value={groupDigits(String(check.amount ?? ''))}
              onChange={e => {
                const digits = digitsOnly(e.target.value)
                set({ statement_check: { ...check, amount: digits ? Number(digits) : null } })
              }} />
          </Field>
          <SwitchRow title="Bayar hari itu" tip="Aktifkan jika semua pembayaran dan pengembalian dana pada tanggal cetak masuk setelah tagihan terbit. Numi akan menguranginya dari tagihan.">
            <Switch aria-label="Bayar hari itu" checked={check.includePayments}
              onCheckedChange={includePayments => set({ statement_check: { ...check, includePayments } })} />
          </SwitchRow>
        </>
      )}
      {plans.map((plan, i) => {
        const purchase = items?.find(t => t.transaction_id === plan.transaction_id)
        const update = (patch: Partial<typeof plan>) => set({ installments: plans.map(p => p === plan ? { ...p, ...patch } : p) })
        return (
          <fieldset key={plan.transaction_id} className="min-w-0 space-y-2 rounded-lg border p-3">
            <legend className="break-words font-semibold">{purchase ? [purchase.date, purchase.description, formatRupiah(purchase.amount)].join(' · ') : `Cicilan ${i + 1}`}</legend>
            <Field id={`first-${i}`} label="Bulan cetak pertama">
              <Input id={`first-${i}`} required type="month" value={plan.first} onChange={e => update({ first: e.target.value })} />
            </Field>
            <Field id={`months-${i}`} label="Tenor (bulan)">
              <Input id={`months-${i}`} required type="number" min={2} max={120} value={plan.months || ''} onChange={e => update({ months: Number(e.target.value) })} />
            </Field>
            <Field id={`monthly-${i}`} label="Pokok per bulan" tip="Isi pokok tanpa bunga. Bulan terakhir memakai sisa harga pembelian. Pengeluaran tetap tercatat penuh saat beli.">
              <Input id={`monthly-${i}`} required inputMode="numeric" value={groupDigits(String(plan.monthly || ''))} onChange={e => update({ monthly: Number(digitsOnly(e.target.value)) })} />
            </Field>
            <Button type="button" variant="outline" onClick={() => set({ installments: plans.filter(p => p !== plan) })}>Hapus cicilan</Button>
          </fieldset>
        )
      })}
      {!options ? (
        <Button type="button" variant="outline" disabled={loading} onClick={load}>{loading ? 'Memuat…' : 'Atur cicilan'}</Button>
      ) : options.length ? (
        <Select items={options} value={null} onValueChange={id => {
          if (id) set({ installments: [...plans, { transaction_id: id, first: '', months: 0, monthly: 0 }] })
        }}>
          <SelectTrigger className="w-full" aria-label="Tambah cicilan"><SelectValue placeholder="Tambah cicilan" /></SelectTrigger>
          <SelectContent>{options.map(o => <SelectItem key={o.value} value={o.value}>{o.label}</SelectItem>)}</SelectContent>
        </Select>
      ) : <p className="text-sm text-muted-foreground">Tidak ada pembelian lain.</p>}
    </div>
  )
}
