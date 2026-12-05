import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Field } from '@/components/settings/shared'
import { digitsOnly, groupDigits } from '@/lib/format'
import type { DebtInput, DebtType } from '@/lib/types'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (input: DebtInput) => Promise<void>
}

export function DebtDialog({ open, onOpenChange, onSubmit }: Props) {
  const [debtType, setDebtType] = useState<DebtType>('receivable')
  const [counterparty, setCounterparty] = useState('')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [dueDate, setDueDate] = useState('')
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!open) return
    setDebtType('receivable')
    setCounterparty('')
    setAmount('')
    setDescription('')
    setDueDate('')
    setNotes('')
    setError(null)
  }, [open])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const num = parseInt(amount || '0', 10)
    if (!counterparty.trim()) {
      setError('Nama pihak wajib diisi.')
      return
    }
    if (!Number.isInteger(num) || num <= 0) {
      setError('Nominal harus lebih dari Rp0.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        debt_type: debtType,
        counterparty: counterparty.trim(),
        principal_amount: num,
        description: description.trim() || undefined,
        due_date: dueDate || undefined,
        notes: notes.trim() || undefined
      })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^[A-Z_]+:\s*/, '') : 'Gagal menyimpan.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={o => { if (!busy) onOpenChange(o) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Catat utang / piutang</DialogTitle>
        </DialogHeader>
        <form onSubmit={save} className="space-y-4">
          <Tabs value={debtType} onValueChange={v => { setDebtType(v as DebtType); setError(null) }}>
            <TabsList className="w-full">
              <TabsTrigger value="receivable" className="flex-1">Piutang</TabsTrigger>
              <TabsTrigger value="payable" className="flex-1">Utang</TabsTrigger>
            </TabsList>
          </Tabs>

          <Field
            id="debt-counterparty"
            label={debtType === 'receivable' ? 'Dipinjam oleh' : 'Berutang ke'}
            tip={debtType === 'receivable' ? 'Orang yang meminjam uang darimu.' : 'Orang atau pihak tempat kamu meminjam.'}
          >
            <Input
              id="debt-counterparty"
              value={counterparty}
              onChange={e => setCounterparty(e.target.value)}
              placeholder="Mis. Budi"
              maxLength={80}
            />
          </Field>

          <div className="grid gap-1.5">
            <Label htmlFor="debt-amount">Nominal</Label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">Rp</span>
              <Input
                id="debt-amount"
                inputMode="numeric"
                className="pl-10 text-right font-medium tabular-nums"
                placeholder="0"
                value={groupedAmount(amount)}
                onChange={e => setAmount(digitsOnly(e.target.value))}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="debt-desc">Keterangan</Label>
            <Input
              id="debt-desc"
              value={description}
              onChange={e => setDescription(e.target.value)}
              placeholder={debtType === 'receivable' ? 'Mis. Talangin makan siang' : 'Mis. Titip belanja'}
              maxLength={160}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="debt-due">Jatuh tempo</Label>
              <Input
                id="debt-due"
                type="date"
                value={dueDate}
                onChange={e => setDueDate(e.target.value)}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="debt-notes">Catatan</Label>
              <Input
                id="debt-notes"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Opsional"
                maxLength={300}
              />
            </div>
          </div>

          {error && <p className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Batal
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function groupedAmount(val: string): string {
  return groupDigits(val)
}
