import { useState } from 'react'
import { Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { api, humanMessage } from '@/lib/api'
import { digitsOnly, groupDigits } from '@/lib/format'
import { isActive, type Account, type AccountType } from '@/lib/types'
import { EditRow, Field, SectionHeader, SwitchRow } from './shared'
import { CardFace, cardColor } from '../CardFace'
import { BillingSettings } from './BillingSettings'

const styleChoices = [
  { label: 'Warna', choices: { auto: 'Ikuti logo', slate: 'Biru tua', sage: 'Hijau', peach: 'Persik', cloud: 'Krem' } },
  { label: 'Logo', choices: { none: 'Tanpa logo', bca: 'BCA', jago: 'Bank Jago', blu: 'blu by BCA Digital', mandiri: 'Mandiri', bri: 'BRI', bni: 'BNI', cimb: 'CIMB Niaga', gopay: 'GoPay', ovo: 'OVO', dana: 'DANA', shopeepay: 'ShopeePay' } },
  { label: 'Jaringan', choices: { none: 'Tanpa jaringan', visa: 'Visa', mastercard: 'Mastercard', gpn: 'GPN' } }
]

function CardDesign({ draft, change }: { draft: Partial<Account>; change: (value: string) => void }) {
  const defaults = 'auto:none:none:off'
  const parts = (draft.card_style || defaults).split(':')
  function update(index: number, value: string) {
    parts[index] = value
    change(parts.join(':'))
  }
  return (
    <div className="space-y-3">
      <SwitchRow title="Desain kartu">
        <Switch aria-label="Desain kartu" checked={!!draft.card_style} onCheckedChange={enabled => change(enabled ? defaults : '')} />
      </SwitchRow>
      {draft.card_style && (
        <>
          <div className={`relative h-[152px] overflow-hidden rounded-xl ${cardColor(draft.card_style)}`}>
            <CardFace card={{ ...draft, account_name: draft.account_name || 'Nama rekening' }} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {styleChoices.map(({ label, choices }, index) => {
              const items = Object.entries(choices).map(([value, label]) => ({ value, label }))
              return (
                <Field key={label} id={`style-${index}`} label={label}>
                  <Select items={items} value={parts[index]} onValueChange={value => value && update(index, value)}>
                    <SelectTrigger id={`style-${index}`} className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {items.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              )
            })}
          </div>
          <SwitchRow title="Ikon nirsentuh">
            <Switch aria-label="Ikon nirsentuh" checked={parts[3] === 'on'} onCheckedChange={v => update(3, v ? 'on' : 'off')} />
          </SwitchRow>
        </>
      )}
    </div>
  )
}

export const ACCOUNT_TYPES: { value: AccountType; label: string }[] = [
  { value: 'bank', label: 'Bank' },
  { value: 'ewallet', label: 'E-wallet' },
  { value: 'cash', label: 'Tunai' },
  { value: 'credit_card', label: 'Kartu kredit' },
  { value: 'investment', label: 'Investasi' },
  { value: 'other', label: 'Lainnya' }
]
const typeLabel = (t: string) => ACCOUNT_TYPES.find(x => x.value === t)?.label ?? t

function accountMeta(a: Account): string {
  const day = (v: unknown) => Number(v) || 0
  const card = a.account_type === 'credit_card'
  return [
    typeLabel(a.account_type),
    a.institution,
    card && day(a.statement_day) > 0 && `cetak tgl ${day(a.statement_day)}`,
    card && day(a.statement_day) > 0 && day(a.due_day) > 0 && `tempo tgl ${day(a.due_day)}`
  ].filter(Boolean).join(' · ')
}

const EMPTY: Partial<Account> = { account_name: '', account_type: 'bank', institution: '', aliases: '', ai_notes: '', is_active: true }

interface Props {
  token: string
  accounts: Account[]
  onSaved: () => void
  onError: (err: unknown, title: string) => void
}

export function AccountsSettings({ token, accounts, onSaved, onError }: Props) {
  const [draft, setDraft] = useState<Partial<Account> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = Boolean(draft?.account_id)

  function open(a?: Account) {
    setError(null)
    setDraft(a ? { ...a, is_active: isActive(a.is_active) } : { ...EMPTY })
  }

  async function save() {
    if (!draft) return
    setBusy(true)
    setError(null)
    try {
      await api.saveAccount(token, draft)
      toast.success(editing ? 'Rekening diperbarui' : 'Rekening ditambahkan')
      setDraft(null)
      onSaved()
    } catch (err) {
      if (/INVALID_SETTINGS/.test(String((err as Error)?.message))) setError(humanMessage(err))
      else onError(err, 'Gagal menyimpan rekening')
    } finally {
      setBusy(false)
    }
  }

  const set = (patch: Partial<Account>) => setDraft(d => ({ ...d, ...patch }))

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Rekening"
        description="AI hanya memilih rekening aktif yang disebut di pesan, lewat nama, institusi, atau alias."
        action={<Button onClick={() => open()}><Plus />Tambah</Button>}
      />
      <Card className="py-0">
        <ul className="divide-y">
          {accounts.map(a => (
            <EditRow
              key={a.account_id}
              name={a.account_name}
              meta={accountMeta(a)}
              inactive={!isActive(a.is_active)}
              onOpen={() => open(a)}
            />
          ))}
        </ul>
      </Card>

      <Dialog open={Boolean(draft)} onOpenChange={o => { if (!o && !busy) setDraft(null) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Ubah rekening' : 'Tambah rekening'}</DialogTitle>
            <DialogDescription>Jangan tulis nomor rekening atau nomor kartu.</DialogDescription>
          </DialogHeader>
          {draft && (
            <form id="account-form" className="grid gap-4" onSubmit={e => { e.preventDefault(); save() }}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="acc-name" label="Nama">
                  <Input id="acc-name" required maxLength={60} value={draft.account_name ?? ''} onChange={e => set({ account_name: e.target.value })} placeholder="Bank Jago" />
                </Field>
                <Field id="acc-type" label="Jenis">
                  <Select items={ACCOUNT_TYPES} value={draft.account_type} onValueChange={v => set({ account_type: v as AccountType })}>
                    <SelectTrigger id="acc-type" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {ACCOUNT_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              {draft.account_type === 'credit_card' && (
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field id="acc-statement" label="Tanggal cetak" tip="Tanggal tagihan kartu dicetak tiap bulan. Pembelian sampai tanggal ini (termasuk harinya) masuk tagihan tersebut. Dipakai untuk menghitung tagihan di beranda.">
                    <Input id="acc-statement" inputMode="numeric" maxLength={2} className="tabular-nums" placeholder="4" value={String(draft.statement_day ?? '')} onChange={e => set({ statement_day: digitsOnly(e.target.value).slice(0, 2) })} />
                  </Field>
                  <Field id="acc-due" label="Jatuh tempo" tip="Tanggal terakhir membayar tagihan. Kalau angkanya tidak lebih besar dari tanggal cetak, dihitung bulan berikutnya. Isi tanggal cetak dulu.">
                    <Input id="acc-due" inputMode="numeric" maxLength={2} className="tabular-nums" placeholder="24" value={String(draft.due_day ?? '')} onChange={e => set({ due_day: digitsOnly(e.target.value).slice(0, 2) })} />
                  </Field>
                  <Field id="acc-opening" label="Utang awal" tip="Utang kartu yang sudah ada sebelum kamu mulai mencatat di Numi. Kosongkan kalau tidak ada. Pelunasan yang kamu catat akan mengurangi angka ini.">
                    <div className="relative">
                      <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">Rp</span>
                      <Input id="acc-opening" inputMode="numeric" className="pl-8 text-right tabular-nums" placeholder="0" value={groupDigits(digitsOnly(String(draft.opening_balance ?? '')))} onChange={e => set({ opening_balance: digitsOnly(e.target.value).slice(0, 11) })} />
                    </div>
                  </Field>
                </div>
              )}
              {draft.account_type === 'credit_card' && draft.account_id && (
                <BillingSettings token={token} draft={draft} set={set} onError={onError} />
              )}
              <Field id="acc-inst" label="Institusi" hint="Opsional, misalnya BCA, Jago, GoTo.">
                <Input id="acc-inst" maxLength={60} value={draft.institution ?? ''} onChange={e => set({ institution: e.target.value })} />
              </Field>
              {['bank', 'credit_card', 'ewallet'].includes(draft.account_type ?? '') && (
                <CardDesign draft={draft} change={card_style => set({ card_style })} />
              )}
              <Field id="acc-aliases" label="Alias" hint="Sebutanmu di chat, pisahkan dengan koma. Harus unik antar rekening aktif.">
                <Input id="acc-aliases" maxLength={400} value={draft.aliases ?? ''} onChange={e => set({ aliases: e.target.value })} placeholder="jago, kantong belanja, qris jago" />
              </Field>
              <Field id="acc-notes" label="Catatan untuk AI" hint="Opsional, maks. 300 karakter.">
                <Textarea id="acc-notes" maxLength={300} rows={2} value={draft.ai_notes ?? ''} onChange={e => set({ ai_notes: e.target.value })} placeholder="Kantong khusus belanja bulanan" />
              </Field>
              <SwitchRow title="Aktif" tip="Nonaktifkan alih-alih menghapus; transaksi lama tetap utuh.">
                <Switch checked={isActive(draft.is_active)} onCheckedChange={v => set({ is_active: v })} aria-label="Aktif" />
              </SwitchRow>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </form>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>Batal</Button>
            <Button type="submit" form="account-form" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
