import { useCallback, useEffect, useState } from 'react'
import { Delete } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { NumiLogo, NumiMascot, type MascotMood } from '@/components/brand'
import { api, humanMessage } from '@/lib/api'
import { cn } from '@/lib/utils'
import { APP_VERSION } from '@/lib/version'

interface Props {
  env: 'production' | 'staging'
  notice?: string | null
  onLoggedIn: (token: string) => void
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'BACK'] as const

export function LoginScreen({ env, notice, onLoggedIn }: Props) {
  const [pin, setPin] = useState('')
  const [error, setError] = useState<string | null>(notice ?? null)
  const [busy, setBusy] = useState(false)
  const [shakeKey, setShakeKey] = useState(0)

  const submit = useCallback(async (value: string) => {
    if (value.length !== 6 || busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await api.login(value)
      onLoggedIn(res.token)
    } catch (err) {
      setError(humanMessage(err))
      setPin('')
      setShakeKey(k => k + 1)
    } finally {
      setBusy(false)
    }
  }, [busy, onLoggedIn])

  const pushDigit = useCallback((d: string) => {
    if (busy) return
    setError(null)
    setPin(curr => {
      if (curr.length >= 6) return curr
      const next = curr + d
      if (next.length === 6) setTimeout(() => submit(next), 90)
      return next
    })
  }, [busy, submit])

  const popDigit = useCallback(() => {
    if (busy) return
    setError(null)
    setPin(curr => curr.slice(0, -1))
  }, [busy])

  const clearPin = useCallback(() => {
    if (busy) return
    setError(null)
    setPin('')
  }, [busy])

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      if (/^\d$/.test(e.key)) {
        e.preventDefault()
        pushDigit(e.key)
      } else if (e.key === 'Backspace') {
        e.preventDefault()
        popDigit()
      } else if (e.key === 'Escape') {
        e.preventDefault()
        clearPin()
      } else if (e.key === 'Enter' && pin.length === 6) {
        e.preventDefault()
        submit(pin)
      }
    }
    function onPaste(e: ClipboardEvent) {
      const digits = (e.clipboardData?.getData('text') || '').replace(/\D/g, '').slice(0, 6)
      if (!digits || busy) return
      e.preventDefault()
      setError(null)
      setPin(digits)
      if (digits.length === 6) submit(digits)
    }
    window.addEventListener('keydown', onKeyDown)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('paste', onPaste)
    }
  }, [busy, pin, pushDigit, popDigit, clearPin, submit])

  const mood: MascotMood = busy ? 'thinking' : error ? 'sad' : 'happy'

  return (
    <main className="fixed inset-0 flex flex-col overflow-y-auto overscroll-none bg-card sm:relative sm:min-h-svh sm:w-full sm:overflow-hidden md:items-center md:justify-center md:bg-background md:p-8">
      {/* Decorative pastel corner shapes & floating dots (Numi brand palette) */}
      <div aria-hidden className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-24 -left-24 size-64 rounded-full bg-brand-blue/15 md:size-88" />
        <div className="absolute -bottom-24 -left-16 size-56 rounded-full bg-brand-sage/35 dark:bg-brand-sage/15 md:size-76" />
        <div className="absolute -right-20 -bottom-20 size-52 rounded-full bg-brand-peach/35 dark:bg-brand-peach/15 md:-right-16 md:-bottom-24 md:size-80 md:bg-brand-blue/20 md:dark:bg-brand-blue/15" />
        <div className="hidden md:block md:absolute md:-right-10 md:-bottom-10 md:size-84 md:rounded-full md:border-2 md:border-brand-peach/60 md:dark:border-brand-peach/25" />
        <div className="absolute top-20 right-10 size-3.5 rounded-full bg-brand-peach/65 dark:bg-brand-peach/25 md:top-14 md:right-16 md:size-10 md:bg-brand-peach/45" />
        <div className="hidden md:block md:absolute md:top-[28%] md:left-[12%] md:size-6 md:rounded-full md:bg-brand-peach/45" />
        <div className="hidden md:block md:absolute md:bottom-[20%] md:left-[38%] md:size-5 md:rounded-full md:bg-brand-blue/25" />
      </div>

      <div className="relative z-10 flex flex-1 flex-col md:w-full md:max-w-4xl md:flex-none md:grid md:grid-cols-[1fr_auto] md:items-center md:gap-12 lg:gap-20">
        {/* Desktop left hero */}
        <section className="hidden md:flex md:flex-col md:items-center md:justify-center md:text-center">
          <NumiLogo className="text-5xl lg:text-6xl" />
          <p className="mt-2.5 text-base text-muted-foreground">Your friendly money companion.</p>
          <div className="relative mt-10 flex items-center justify-center">
            <div aria-hidden className="absolute size-52 rounded-full bg-brand-blue/12 dark:bg-brand-blue/20" />
            <NumiMascot mood={mood} size={180} className="relative -rotate-6" />
          </div>
        </section>

        {/* Mobile full-screen stack / Desktop floating white card */}
        <section className="flex flex-1 flex-col items-center justify-center px-6 pt-10 pb-[max(2rem,env(safe-area-inset-bottom))] md:w-[360px] md:flex-none md:rounded-3xl md:border md:border-border/50 md:bg-card md:px-8 md:py-9 md:shadow-[0_20px_50px_-15px_rgba(38,55,70,0.12)]">
          {/* Mobile-only brand header */}
          <div className="flex flex-col items-center text-center md:hidden">
            <NumiMascot mood={mood} size={92} className="mx-auto mb-3" />
            <div className="flex items-center justify-center gap-2">
              <NumiLogo className="text-3xl" />
              {env === 'staging' && <Badge variant="outline">Staging</Badge>}
            </div>
            <p className="mt-1.5 text-xs text-muted-foreground">Your friendly money companion.</p>
          </div>

          {/* Desktop-only PIN card header (no duplicate mascot/logo) */}
          <div className="hidden md:flex md:flex-col md:items-center md:text-center">
            {env === 'staging' && (
              <Badge variant="secondary" className="mb-3 border-0 bg-brand-blue/15 text-primary">
                Staging
              </Badge>
            )}
            <h1 className="font-heading text-xl font-bold tracking-tight text-foreground">
              Enter your PIN
            </h1>
            <p className="mt-1 text-xs text-muted-foreground">to continue</p>
          </div>

          {/* 6 PIN dots */}
          <div className="mt-6 w-full space-y-2">
            <div
              key={shakeKey}
              role="group"
              aria-label="PIN 6 digit"
              className={cn(
                'flex items-center justify-center gap-3.5 py-1.5',
                shakeKey > 0 && 'animate-numi-shake'
              )}
            >
              {Array.from({ length: 6 }, (_, i) => {
                const filled = i < pin.length
                return (
                  <span
                    key={i}
                    aria-hidden
                    className={cn(
                      'size-2.5 rounded-full transition-all duration-150',
                      filled
                        ? cn('animate-numi-dot', error ? 'bg-destructive' : 'bg-primary')
                        : error
                          ? 'bg-destructive/25'
                          : 'bg-muted-foreground/25'
                    )}
                  />
                )
              })}
            </div>

            <p role="alert" aria-live="polite" className={cn(
              'min-h-5 text-center text-xs',
              error ? 'text-destructive' : 'text-muted-foreground'
            )}>
              {busy ? 'Memeriksa…' : error}
            </p>
          </div>

          {/* 3x4 soft numeric keypad */}
          <div className="mt-3 mx-auto grid w-full max-w-[260px] grid-cols-3 justify-items-center gap-4 md:max-w-[236px] md:gap-3.5">
            {KEYS.map(key => {
              if (key === 'C') {
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy || pin.length === 0}
                    onClick={clearPin}
                    aria-label="Hapus semua"
                    className="flex size-16 items-center justify-center rounded-full text-sm font-medium text-muted-foreground transition-all select-none hover:bg-secondary/70 active:scale-92 disabled:pointer-events-none disabled:opacity-40 md:size-14"
                  >
                    Hapus
                  </button>
                )
              }
              if (key === 'BACK') {
                return (
                  <button
                    key={key}
                    type="button"
                    disabled={busy || pin.length === 0}
                    onClick={popDigit}
                    aria-label="Hapus satu digit"
                    className="flex size-16 items-center justify-center rounded-full text-muted-foreground transition-all select-none hover:bg-secondary/70 active:scale-92 disabled:pointer-events-none disabled:opacity-40 md:size-14"
                  >
                    <Delete className="size-5" />
                  </button>
                )
              }
              return (
                <button
                  key={key}
                  type="button"
                  disabled={busy}
                  onClick={() => pushDigit(key)}
                  className="flex size-16 items-center justify-center rounded-full bg-secondary/75 text-xl font-medium tabular-nums text-foreground transition-all select-none hover:bg-secondary active:scale-92 active:bg-primary/15 disabled:pointer-events-none disabled:opacity-50 md:size-14 md:text-lg"
                >
                  {key}
                </button>
              )
            })}
          </div>
          <p className="mt-6 text-[11px] text-muted-foreground/70">Numi {APP_VERSION}</p>
        </section>
      </div>
    </main>
  )
}
