import { useEffect, useState } from 'react'
import { Lightbulb, RefreshCw, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { api, humanMessage } from '@/lib/api'
import { monthLabel } from '@/lib/format'
import type { MonthlyReview } from '@/lib/types'

interface Props {
  token: string
  month: string
  onError: (err: unknown, title: string) => void
}

/**
 * On-demand AI review of the selected month. Generated only when asked (it calls
 * Gemini); the server caches it until the data changes. Kept in memory per month.
 */
export function ReviewCard({ token, month, onError }: Props) {
  const [byMonth, setByMonth] = useState<Record<string, MonthlyReview>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const data = byMonth[month]

  useEffect(() => { setError(null) }, [month])

  async function generate(fresh: boolean) {
    setBusy(true)
    setError(null)
    try {
      const res = await api.monthlyReview(token, month, fresh)
      setByMonth(m => ({ ...m, [month]: res }))
    } catch (err) {
      if (/AI_UNAVAILABLE/.test(String((err as Error)?.message))) setError(humanMessage(err))
      else onError(err, 'Review gagal dibuat')
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-3">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-1.5 text-sm"><Sparkles className="size-4" /> Review AI</CardTitle>
          <CardDescription>
            {data
              ? `${monthLabel(month)}${data.is_month_to_date ? ` · sampai tanggal ${data.days_counted}` : ''}`
              : `Ringkasan dan saran untuk ${monthLabel(month)}, dari angka di dashboard.`}
          </CardDescription>
        </div>
        {data && (
          <Button variant="ghost" size="icon-sm" onClick={() => generate(true)} disabled={busy} aria-label="Buat ulang review">
            <RefreshCw className={busy ? 'animate-spin' : ''} />
          </Button>
        )}
      </CardHeader>
      <CardContent>
        {busy && !data ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : data ? (
          <div className="space-y-4 text-sm">
            <p className="leading-relaxed">{data.review.summary}</p>
            {data.review.highlights.length > 0 && (
              <ul className="space-y-1.5 text-muted-foreground">
                {data.review.highlights.map((h, i) => <li key={i} className="flex gap-2"><span aria-hidden>•</span><span>{h}</span></li>)}
              </ul>
            )}
            {data.review.suggestions.length > 0 && (
              <div className="space-y-2 rounded-lg bg-muted/60 p-3">
                <p className="flex items-center gap-1.5 text-xs font-medium"><Lightbulb className="size-3.5" /> Saran</p>
                <ol className="space-y-1.5">
                  {data.review.suggestions.map((s, i) => (
                    <li key={i} className="flex gap-2"><span className="tabular-nums text-muted-foreground">{i + 1}.</span><span>{s}</span></li>
                  ))}
                </ol>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Dibuat AI dari angka bulan ini; angka dihitung sistem, cek kembali sebelum mengambil keputusan.</p>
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
