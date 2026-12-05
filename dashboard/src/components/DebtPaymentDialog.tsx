import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RupiahText } from '@/components/RupiahText'
import { digitsOnly, groupDigits } from '@/lib/format'
import type { DebtPaymentInput, DebtRecord } from '@/lib/types'

interface Props {
  debt: DebtRecord | null
  onOpenChange: (open: boolean) => void
  onSubmit: (input: DebtPaymentInput) => Promise<void>
}

function localTodayYmd() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function DebtPaymentDialog({ debt, onOpenChange, onSubmit }: Props) {
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(localTodayYmd)
  const [notes, setNotes] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!debt) return
    setAmount(String(debt.remaining_amount || ''))
    setDate(localTodayYmd())
    setNotes('')
    setError(null)
  }, [debt])

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!debt) return
    const num = parseInt(amount || '0', 10)
    if (!Number.isInteger(num) || num <= 0) {
      setError('Nominal pembayaran harus lebih dari Rp0.')
      return
    }
    if (num > debt.remaining_amount) {
      setError('Nominal melebihi sisa tagihan.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        debt_id: debt.debt_id,
        amount: num,
        date,
        notes: notes.trim() || undefined
      })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^[A-Z_]+:\s*/, '') : 'Gagal mencatat pembayaran.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={Boolean(debt)} onOpenChange={o => { if (!busy) onOpenChange(o) }}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{debt ? `Bayar · ${debt.counterparty}` : 'Catat pembayaran'}</DialogTitle>
        </DialogHeader>
        {debt && (
          <form onSubmit={save} className="space-y-4">
            <div className="flex items-center justify-between rounded-lg bg-muted/50 px-3 py-2 text-sm">
              <span className="text-muted-foreground">Sisa tagihan</span>
              <span className="font-semibold tabular-nums">
                <RupiahText amount={debt.remaining_amount} />
              </span>
            </div>

            <div className="grid gap-1.5">
              <div className="flex items-center justify-between">
                <Label htmlFor="pay-amount">Nominal bayar</Label>
                {Number(amount) !== debt.remaining_amount && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(debt.remaining_amount))}
                    className="text-xs font-medium text-primary hover:underline"
                  >
                    Lunasi penuh
                  </button>
                )}
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">Rp</span>
                <Input
                  id="pay-amount"
                  inputMode="numeric"
                  className="pl-10 text-right font-medium tabular-nums"
                  value={groupDigits(amount)}
                  onChange={e => setAmount(digitsOnly(e.target.value))}
                />
              </div>
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="pay-date">Tanggal</Label>
              <Input id="pay-date" type="date" value={date} onChange={e => setDate(e.target.value)} required />
            </div>

            <div className="grid gap-1.5">
              <Label htmlFor="pay-notes">Catatan</Label>
              <Input
                id="pay-notes"
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder="Opsional"
                maxLength={300}
              />
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
                Batal
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? 'Menyimpan…' : Number(amount) === debt.remaining_amount ? 'Lunasi' : 'Catat cicilan'}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
