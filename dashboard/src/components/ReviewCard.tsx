import { useEffect, useState } from 'react'
import { Lightbulb, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, humanMessage } from '@/lib/api'
import { monthLabel, shortDate, shortRange } from '@/lib/format'
import type { MonthlyReview, PeriodConfig } from '@/lib/types'

interface Props {
  token: string
  month: string
  period?: PeriodConfig
  onError: (err: unknown, title: string) => void
}

/**
 * AI review of the selected month/period. Opening a month loads the saved review (no
 * Gemini call); "Buat review" generates one and the server saves it to the sheet;
 * ↻ regenerates. Kept in memory per month+period while the page is open.
 */
export function ReviewCard({ token, month, period, onError }: Props) {
  const [byKey, setByKey] = useState<Record<string, MonthlyReview>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [checked, setChecked] = useState<Record<string, boolean>>({})
  const cacheKey = `${month}:${period?.mode ?? 'monthly'}:${period?.payday_day ?? 25}`
  const data = byKey[cacheKey]?.review ? byKey[cacheKey] : undefined
  const review = data?.review

  useEffect(() => {
    setError(null)
    if (checked[cacheKey]) return
    let alive = true
    api.monthlyReview(token, month, { savedOnly: true })
      .then(res => {
        if (!alive) return
        setChecked(c => ({ ...c, [cacheKey]: true }))
        if (res.review) setByKey(m => ({ ...m, [cacheKey]: res }))
      })
      .catch(() => { /* the button still works */ })
    return () => { alive = false }
  }, [token, month, cacheKey, checked])

  async function generate(fresh: boolean) {
    setBusy(true)
    setError(null)
    try {
      const res = await api.monthlyReview(token, month, { fresh })
      setByKey(m => ({ ...m, [cacheKey]: res }))
    } catch (err) {
      if (/AI_UNAVAILABLE/.test(String((err as Error)?.message))) setError(humanMessage(err))
      else onError(err, 'Review gagal dibuat')
    } finally {
      setBusy(false)
    }
  }

  const periodDesc = data?.period_mode === 'payday' && (data.payday_day ?? 1) > 1 && data.period_from
    ? shortRange(data.period_from, data.is_month_to_date && data.counted_to ? data.counted_to : (data.period_to ?? data.period_from))
    : (data?.is_month_to_date && data.days_counted ? `s.d. tgl ${data.days_counted}` : monthLabel(month))

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-1.5 text-base sm:text-sm"><Sparkles className="size-4" /> Review AI</CardTitle>
          {review && (
            <CardDescription>
              {`${periodDesc} · dibuat ${shortDate(review.generated_at)}`}
            </CardDescription>
          )}
        </div>
        {review && (
          <Button variant="ghost" size="icon-sm" onClick={() => generate(true)} disabled={busy} aria-label="Buat ulang review" title="Buat ulang">
            <RefreshCw className={busy ? 'animate-spin' : ''} />
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {busy && !review ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : review ? (
          <div className="space-y-4 text-sm">
            <p className="leading-relaxed">{review.summary}</p>
            {review.highlights.length > 0 && (
              <ul className="space-y-1.5 text-muted-foreground">
                {review.highlights.map((h, i) => <li key={i} className="flex gap-2"><span aria-hidden>•</span><span>{h}</span></li>)}
              </ul>
            )}
            {review.suggestions.length > 0 && (
              <div className="space-y-2 rounded-lg bg-muted/60 p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium"><Lightbulb className="size-3.5" /> Saran</p>
                <ol className="space-y-1.5">
                  {review.suggestions.map((s, i) => (
                    <li key={i} className="flex gap-2"><span className="tabular-nums text-muted-foreground">{i + 1}.</span><span>{s}</span></li>
                  ))}
                </ol>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Dibuat AI · cek kembali</p>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-3">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button variant="outline" onClick={() => generate(false)} disabled={busy}>
              <Sparkles /> Buat review
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
