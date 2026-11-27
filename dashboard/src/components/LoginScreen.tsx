import { useState, type FormEvent } from 'react'
import { LockKeyhole } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { api, humanMessage } from '@/lib/api'

interface Props {
  env: 'production' | 'staging'
  notice?: string | null
  onLoggedIn: (token: string) => void
}

export function LoginScreen({ env, notice, onLoggedIn }: Props) {
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(notice ?? null)
  const [busy, setBusy] = useState(false)

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const res = await api.login(password)
      setPassword('')
      onLoggedIn(res.token)
    } catch (err) {
      setError(humanMessage(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/40 px-4 py-10">
      <Card className="w-full max-w-sm">
        <CardHeader>
          <div className="mb-2 flex size-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            <LockKeyhole className="size-4" aria-hidden />
          </div>
          <CardTitle className="flex items-center gap-2 text-base">
            Suis Finance
            {env === 'staging' && <Badge variant="outline">Staging</Badge>}
          </CardTitle>
          <CardDescription>Masukkan password untuk membuka dashboard.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4">
            <input type="text" name="username" value="owner" autoComplete="username" readOnly hidden />
            <div className="grid gap-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                type="password"
                autoComplete="current-password"
                autoFocus
                required
                value={password}
                onChange={e => setPassword(e.target.value)}
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'login-error' : undefined}
                className="h-10"
              />
            </div>
            {error && (
              <p id="login-error" role="alert" className="text-sm text-destructive">{error}</p>
            )}
            <Button type="submit" size="lg" className="h-10" disabled={busy || !password}>
              {busy ? 'Memeriksa…' : 'Masuk'}
            </Button>
          </form>
        </CardContent>
      </Card>
    </main>
  )
}
