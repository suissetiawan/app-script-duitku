import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { formatRupiah } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { AccountAmount, BudgetProgress, CategoryAmount } from '@/lib/types'

function Rows({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-4">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="space-y-2">
          <Skeleton className="h-4 w-1/2" />
          <Skeleton className="h-1 w-full" />
        </div>
      ))}
    </div>
  )
}

function Empty({ children }: { children: string }) {
  return <p className="py-6 text-center text-[15px] text-muted-foreground sm:text-sm">{children}</p>
}

export function CategoryCard({
  data, total, loading, selectedId, onSelect
}: {
  data?: CategoryAmount[]
  total: number
  loading: boolean
  selectedId?: string | null
  onSelect?: (categoryId: string, categoryName: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Per kategori</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? <Rows /> : !data?.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <ul className="space-y-3">
            {data.map(c => {
              const pct = total > 0 ? Math.round((c.amount / total) * 100) : 0
              const active = selectedId === c.category_id
              const inner = (
                <>
                  <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
                    <span className="truncate">{c.category_name}</span>
                    <span className="shrink-0 tabular-nums">
                      {formatRupiah(c.amount)} <span className="text-muted-foreground">· {pct}%</span>
                    </span>
                  </div>
                  <Progress value={pct} aria-label={`${c.category_name} ${pct}%`} />
                </>
              )
              return (
                <li key={c.category_id}>
                  {onSelect ? (
                    <button
                      type="button"
                      onClick={() => onSelect(c.category_id, c.category_name)}
                      aria-pressed={active}
                      className={cn(
                        'w-full space-y-1.5 rounded-lg px-2 py-1.5 -mx-2 text-left transition-colors hover:bg-muted/60',
                        active && 'bg-primary/10 ring-1 ring-primary/30'
                      )}
                    >
                      {inner}
                    </button>
                  ) : (
                    <div className="space-y-1.5">{inner}</div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

/** Expense per paying account; transfers and reversals excluded. */
export function AccountCard({
  data, loading, selectedId, onSelect
}: {
  data?: AccountAmount[]
  loading: boolean
  selectedId?: string | null
  onSelect?: (accountId: string, accountName: string) => void
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Per rekening</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? <Rows /> : !data?.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <ul className="space-y-3">
            {data.map(a => {
              const active = selectedId === a.account_id
              const inner = (
                <>
                  <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
                    <span className="truncate">{a.account_name}</span>
                    <span className="shrink-0 tabular-nums">
                      {formatRupiah(a.amount)} <span className="text-muted-foreground">· {a.share_pct}%</span>
                    </span>
                  </div>
                  <Progress value={a.share_pct} aria-label={`${a.account_name} ${a.share_pct}%`} />
                </>
              )
              return (
                <li key={a.account_id}>
                  {onSelect ? (
                    <button
                      type="button"
                      onClick={() => onSelect(a.account_id, a.account_name)}
                      aria-pressed={active}
                      className={cn(
                        'w-full space-y-1.5 rounded-lg px-2 py-1.5 -mx-2 text-left transition-colors hover:bg-muted/60',
                        active && 'bg-primary/10 ring-1 ring-primary/30'
                      )}
                    >
                      {inner}
                    </button>
                  ) : (
                    <div className="space-y-1.5">{inner}</div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}

export function BudgetCard({ data, loading }: { data?: BudgetProgress[]; loading: boolean }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Anggaran</CardTitle>
      </CardHeader>
      <CardContent>
        {loading ? <Rows count={2} /> : !data?.length ? <Empty>Belum ada anggaran.</Empty> : (
          <ul className="space-y-4">
            {data.map(b => (
              <li key={b.budget_id} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
                  <span className="truncate">{b.category_name}</span>
                  <span className={cn('shrink-0 tabular-nums', b.is_over_budget && 'text-destructive')}>
                    {b.percentage_used}%
                  </span>
                </div>
                <Progress
                  value={Math.min(100, b.percentage_used)}
                  aria-label={`${b.category_name} ${b.percentage_used}%`}
                  className={cn(b.is_over_budget && '[&_[data-slot=progress-indicator]]:bg-destructive')}
                />
                <p className="text-[13px] text-muted-foreground tabular-nums sm:text-xs">
                  {formatRupiah(b.actual_spending)} dari {formatRupiah(b.planned_amount)}
                  {' · '}
                  {b.remaining_amount >= 0 ? `sisa ${formatRupiah(b.remaining_amount)}` : `lebih ${formatRupiah(-b.remaining_amount)}`}
                </p>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
