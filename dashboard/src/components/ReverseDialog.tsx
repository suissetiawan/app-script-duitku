import { useEffect, useState } from 'react'
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { formatRupiah, shortDate } from '@/lib/format'
import type { Transaction } from '@/lib/types'

interface Props {
  transaction: Transaction | null
  onOpenChange: (open: boolean) => void
  onConfirm: (reason: string) => Promise<void>
}

export function ReverseDialog({ transaction, onOpenChange, onConfirm }: Props) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { if (transaction) setReason('') }, [transaction])

  async function confirm() {
    setBusy(true)
    try {
      await onConfirm(reason.trim() || 'Dibatalkan melalui dashboard')
    } finally {
      setBusy(false)
    }
  }

  return (
    <AlertDialog open={Boolean(transaction)} onOpenChange={open => { if (!busy) onOpenChange(open) }}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>Batalkan transaksi?</AlertDialogTitle>
          <AlertDialogDescription>
            {transaction && (
              <>
                {transaction.description || 'Transaksi'} · {formatRupiah(transaction.amount)} · {shortDate(transaction.date)}.{' '}
              </>
            )}
            Tetap tersimpan di riwayat, tapi tidak dihitung lagi.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="grid gap-2">
          <Label htmlFor="reverse-reason">Alasan</Label>
          <Input
            id="reverse-reason"
            placeholder="Opsional"
            value={reason}
            onChange={e => setReason(e.target.value)}
            maxLength={200}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Kembali</AlertDialogCancel>
          <Button variant="destructive" onClick={confirm} disabled={busy}>
            {busy ? 'Memproses…' : 'Ya, batalkan'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
