import { useState } from 'react'
import { Pencil, Plus } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { api, humanMessage } from '@/lib/api'
import { digitsOnly, formatRupiah, groupDigits } from '@/lib/format'
import { isActive, type Category } from '@/lib/types'
import { Chips, Field, SectionHeader } from './shared'

const TYPES = [
  { value: 'expense', label: 'Pengeluaran' },
  { value: 'income', label: 'Pemasukan' }
]

interface Props {
  token: string
  categories: Category[]
  onSaved: () => void
  onError: (err: unknown, title: string) => void
}

export function CategoriesSettings({ token, categories, onSaved, onError }: Props) {
  const [type, setType] = useState<'expense' | 'income'>('expense')
  const [draft, setDraft] = useState<Partial<Category> | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const editing = Boolean(draft?.category_id)
  const shown = categories.filter(c => c.category_type === type)

  function open(c?: Category) {
    setError(null)
    setDraft(c
      ? { ...c, is_active: isActive(c.is_active), daily_limit: Number(c.daily_limit) > 0 ? String(c.daily_limit) : '' }
      : { category_name: '', category_type: type, keywords: '', ai_notes: '', daily_limit: '', is_active: true })
  }

  async function save() {
    if (!draft) return
    setBusy(true)
    setError(null)
    try {
      const limit = draft.category_type === 'expense' ? parseInt(String(draft.daily_limit || '0'), 10) || 0 : 0
      await api.saveCategory(token, { ...draft, daily_limit: limit })
      toast.success(editing ? 'Kategori diperbarui' : 'Kategori ditambahkan')
      setDraft(null)
      onSaved()
    } catch (err) {
      if (/INVALID_SETTINGS/.test(String((err as Error)?.message))) setError(humanMessage(err))
      else onError(err, 'Gagal menyimpan kategori')
    } finally {
      setBusy(false)
    }
  }

  const set = (patch: Partial<Category>) => setDraft(d => ({ ...d, ...patch }))

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Kategori"
        description="AI memilih kategori dari nama, keyword, dan catatan — jenisnya harus sesuai jenis transaksi."
        action={<Button onClick={() => open()}><Plus />Tambah kategori</Button>}
      />
      <Tabs value={type} onValueChange={v => setType(v as 'expense' | 'income')}>
        <TabsList>
          <TabsTrigger value="expense">Pengeluaran</TabsTrigger>
          <TabsTrigger value="income">Pemasukan</TabsTrigger>
        </TabsList>
      </Tabs>
      <Card className="py-0">
        {shown.length === 0 ? (
          <p className="py-8 text-center text-sm text-muted-foreground">Belum ada kategori.</p>
        ) : (
          <ul className="divide-y">
            {shown.map(c => (
              <li key={c.category_id} className="flex items-start gap-3 px-4 py-3">
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-medium">{c.category_name}</span>
                    {!isActive(c.is_active) && <Badge variant="outline">Nonaktif</Badge>}
                  </div>
                  <Chips value={c.keywords} />
                  {Number(c.daily_limit) > 0 && (
                    <p className="text-xs text-muted-foreground tabular-nums">Batas {formatRupiah(Number(c.daily_limit))}/hari</p>
                  )}
                  {c.ai_notes && <p className="text-xs text-muted-foreground">{c.ai_notes}</p>}
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Ubah ${c.category_name}`} onClick={() => open(c)}>
                  <Pencil />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Dialog open={Boolean(draft)} onOpenChange={o => { if (!o && !busy) setDraft(null) }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing ? 'Ubah kategori' : 'Tambah kategori'}</DialogTitle>
            <DialogDescription>
              {editing ? 'Jenis kategori tidak bisa diubah supaya riwayat transaksi tetap benar.' : 'Pilih jenis dengan benar; tidak bisa diubah setelah disimpan.'}
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <form id="category-form" className="grid gap-4" onSubmit={e => { e.preventDefault(); save() }}>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id="cat-name" label="Nama">
                  <Input id="cat-name" required maxLength={60} value={draft.category_name ?? ''} onChange={e => set({ category_name: e.target.value })} placeholder="Hewan Peliharaan" />
                </Field>
                <Field id="cat-type" label="Jenis">
                  <Select items={TYPES} value={draft.category_type} onValueChange={v => set({ category_type: v as 'expense' | 'income' })} disabled={editing}>
                    <SelectTrigger id="cat-type" className="w-full"><SelectValue /></SelectTrigger>
                    <SelectContent>
                      {TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </Field>
              </div>
              <Field id="cat-keywords" label="Keyword" hint="Kata yang menandakan kategori ini, pisahkan dengan koma.">
                <Input id="cat-keywords" maxLength={600} value={draft.keywords ?? ''} onChange={e => set({ keywords: e.target.value })} placeholder="kucing, whiskas, pasir kucing" />
              </Field>
              {draft.category_type === 'expense' && (
                <Field id="cat-limit" label="Batas harian" hint="Opsional. Alert dikirim saat pengeluaran kategori ini dalam sehari melewati batas.">
                  <div className="relative">
                    <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-sm text-muted-foreground">Rp</span>
                    <Input
                      id="cat-limit"
                      inputMode="numeric"
                      className="pl-8 tabular-nums"
                      placeholder="Tanpa batas"
                      value={groupDigits(String(draft.daily_limit ?? ''))}
                      onChange={e => set({ daily_limit: digitsOnly(e.target.value) })}
                    />
                  </div>
                </Field>
              )}
              <Field id="cat-notes" label="Catatan untuk AI" hint="Opsional, maks. 300 karakter.">
                <Textarea id="cat-notes" maxLength={300} rows={2} value={draft.ai_notes ?? ''} onChange={e => set({ ai_notes: e.target.value })} placeholder="Netflix, Spotify, iCloud dan langganan digital lain" />
              </Field>
              <label className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5">
                <span className="grid gap-0.5">
                  <span className="text-sm font-medium">Aktif</span>
                  <span className="text-xs text-muted-foreground">Kategori nonaktif tidak bisa dipilih AI.</span>
                </span>
                <Switch checked={isActive(draft.is_active)} onCheckedChange={v => set({ is_active: v })} />
              </label>
              {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            </form>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)} disabled={busy}>Batal</Button>
            <Button type="submit" form="category-form" disabled={busy}>{busy ? 'Menyimpan…' : 'Simpan'}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
