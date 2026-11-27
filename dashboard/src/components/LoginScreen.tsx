import { useState } from 'react'
import { LockKeyhole } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { api, humanMessage } from '@/lib/api'
import { PinInput } from './PinInput'

interface Props {
  env: 'production' | 'staging'
  notice?: string | null
  onLoggedIn: (token: string) => void
}

export function LoginScreen({ env, notice, onLoggedIn }: Props) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(notice ?? null)
  const [busy, setBusy] = useState(false)

  async function submit(value = pin) {
    if (value.length !== 6 || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.login(value)
      onLoggedIn(res.token)
    } catch (err) {
      setError(humanMessage(err))
      setPin('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div className="mx-auto mb-2 flex size-10 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <LockKeyhole className="size-4" aria-hidden />
          </div>
          <CardTitle className="flex items-center justify-center gap-2 text-base">
            Suis Finance
            {env === 'staging' && <Badge variant="outline">Staging</Badge>}
          </CardTitle>
          <CardDescription>Masukkan PIN 6 digit.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={e => { e.preventDefault(); submit() }} className="grid gap-4">
            <PinInput
              value={pin}
              onChange={v => { setPin(v); if (error) setError(null) }}
              onComplete={submit}
              disabled={busy}
              autoFocus
              invalid={Boolean(error)}
              label="PIN"
            />
            <p role="alert" aria-live="polite" className="min-h-5 text-center text-sm text-destructive">{error}</p>
            <Button type="submit" size="lg" className="h-10" disabled={busy || pin.length !== 6}>
              {busy ? 'Memeriksa…' : 'Masuk'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
