import { useEffect, useState } from 'react'
import { Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DetailDialog, OpenableHeader } from '@/components/DetailDialog'
import { Skeleton } from '@/components/ui/skeleton'
import { api, humanMessage } from '@/lib/api'
import { monthLabel, shortDate, shortRange } from '@/lib/format'
import { pageCache, type PageKey } from '@/lib/pageCache'
import { usePageData } from '@/lib/usePageData'
import { cn } from '@/lib/utils'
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
 * "Buat ulang" regenerates. The card shows the summary; highlights and suggestions open from the arrow. Kept in memory per month+period.
 */
export function ReviewCard({ token, month, period, onError }: Props) {
  const [busy, setBusy] = useState(false)
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const cacheKey: PageKey = `review:${month}:${period?.mode ?? 'monthly'}:${period?.payday_day ?? 25}`
  const { data: saved } = usePageData<MonthlyReview>({
    key: cacheKey,
    fetch: () => api.monthlyReview(token, month, { savedOnly: true }),
    onError: () => { /* the button still works */ }
  })
  const data = saved?.review ? saved : undefined
  const review = data?.review

  useEffect(() => { setError(null) }, [cacheKey])

  async function generate(fresh: boolean) {
    setBusy(true)
    setError(null)
    try {
      const res = await api.monthlyReview(token, month, { fresh })
      pageCache.put(cacheKey, res)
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
      <OpenableHeader title="Review AI" icon={<Sparkles className="size-4 shrink-0" />} onOpen={review ? () => setOpen(true) : undefined} />
      <CardContent>
        {busy && !review ? (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : review ? (
          <div className="space-y-3">
            <p className="max-w-prose text-sm leading-relaxed">{review.summary}</p>
            <p className="text-xs text-muted-foreground">Dibuat AI · cek kembali</p>
          </div>
        ) : (
          <div className="flex flex-col items-start gap-3">
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button variant="outline" onClick={() => generate(false)} disabled={busy}>Buat review</Button>
          </div>
        )}
      </CardContent>

      {review && (
        <DetailDialog open={open} onOpenChange={setOpen} title="Review AI">
          <div aria-busy={busy} className={cn('space-y-5 text-sm', busy && 'opacity-60')}>
            <p className="text-xs text-muted-foreground">{periodDesc} · dibuat {shortDate(review.generated_at)}</p>
            {review.highlights.length > 0 && (
              <ul className="list-disc space-y-1.5 pl-4 marker:text-muted-foreground">
                {review.highlights.map((h, i) => <li key={i}>{h}</li>)}
              </ul>
            )}
            {review.suggestions.length > 0 && (
              <section className="space-y-2">
                <h3 className="font-semibold">Saran</h3>
                <ol className="list-decimal space-y-1.5 pl-4 marker:text-muted-foreground">
                  {review.suggestions.map((s, i) => <li key={i}>{s}</li>)}
                </ol>
              </section>
            )}
            {error && <p role="alert" className="text-destructive">{error}</p>}
            <Button variant="outline" onClick={() => generate(true)} disabled={busy}>{busy ? 'Menyusun…' : 'Buat ulang'}</Button>
          </div>
        </DetailDialog>
      )}
    </Card>
  )
}
