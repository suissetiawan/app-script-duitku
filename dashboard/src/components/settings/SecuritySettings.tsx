import { useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { api, humanMessage } from '@/lib/api'
import { PinInput } from '../PinInput'
import { SectionHeader } from './shared'

interface Props {
  token: string
  onTokenChange: (t: string) => void
  onError: (err: unknown, title: string) => void
}

export function SecuritySettings({ token, onTokenChange, onError }: Props) {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const mismatch = confirm.length === 6 && confirm !== next
  const ready = current.length === 6 && next.length === 6 && confirm === next

  async function submit() {
    setBusy(true)
    setError(null)
    try {
      const res = await api.changePin(token, current, next)
      onTokenChange(res.token)
      setCurrent(''); setNext(''); setConfirm('')
      toast.success('PIN diganti', { description: 'Sesi di perangkat lain otomatis keluar.' })
    } catch (err) {
      const msg = String((err as Error)?.message)
      if (/INVALID_PIN|LOGIN_FAILED|LOGIN_LOCKED/.test(msg)) setError(humanMessage(err))
      else onError(err, 'Gagal mengganti PIN')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Keamanan"
        description="PIN 6 digit untuk membuka dashboard. Setelah diganti, semua perangkat lain otomatis keluar."
      />
      <Card>
        <CardContent>
          <form className="grid max-w-sm gap-5" onSubmit={e => { e.preventDefault(); if (ready) submit() }}>
            <div className="grid gap-2">
              <Label>PIN saat ini</Label>
              <PinInput value={current} onChange={setCurrent} label="PIN saat ini" disabled={busy} />
            </div>
            <div className="grid gap-2">
              <Label>PIN baru</Label>
              <PinInput value={next} onChange={setNext} label="PIN baru" disabled={busy} />
              <p className="text-xs text-muted-foreground">Hindari angka sama semua atau berurutan (000000, 123456).</p>
            </div>
            <div className="grid gap-2">
              <Label>Ulangi PIN baru</Label>
              <PinInput value={confirm} onChange={setConfirm} label="Ulangi PIN baru" disabled={busy} invalid={mismatch} />
              {mismatch && <p className="text-xs text-destructive">PIN baru tidak sama.</p>}
            </div>
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="justify-self-start" disabled={busy || !ready}>
              {busy ? 'Menyimpan…' : 'Ganti PIN'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  )
}
