import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailDialog, OpenableHeader } from '@/components/DetailDialog'
import { RupiahText } from '@/components/RupiahText'
import { mergeCategories, type CategoryRow } from '@/lib/categories'
import { cappedPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { BudgetProgress, CategoryAmount } from '@/lib/types'

const COMPACT_ROWS = 4

export function Rows({ count = 3 }: { count?: number }) {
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

export function Empty({ children }: { children: string }) {
  return <p className="py-6 text-center text-sm text-muted-foreground">{children}</p>
}

/** A list row that is one tap target. A div, because the amounts inside are buttons themselves. */
export function SelectableRow({ onSelect, children }: { onSelect: () => void; children: React.ReactNode }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={e => {
        if (e.target !== e.currentTarget) return
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      className="-mx-2 flex min-h-11 w-[calc(100%+1rem)] cursor-pointer flex-col justify-center gap-1.5 rounded-lg px-2 py-1 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none active:bg-muted"
    >
      {children}
    </div>
  )
}

/** The bar is always budget used, so a category without a budget has no bar. */
function BudgetBar({ row }: { row: CategoryRow }) {
  if (!row.budget) return null
  return (
    <Progress
      value={Math.min(100, row.budget.percentage_used)}
      aria-label={`${row.name}: ${row.budget.percentage_used}% anggaran terpakai`}
      className={cn(row.budget.is_over_budget && '[&_[data-slot=progress-indicator]]:bg-destructive')}
    />
  )
}

function Remaining({ budget }: { budget: BudgetProgress }) {
  return budget.remaining_amount >= 0
    ? <span className="text-muted-foreground">sisa <RupiahText amount={budget.remaining_amount} /></span>
    : <span className="text-destructive">lebih <RupiahText amount={-budget.remaining_amount} /></span>
}

/** Spending per category together with its budget: over budget first, then the largest. */
export function CategoryCard({ data, budgets, total, loading, onSelect, onBudget }: {
  data?: CategoryAmount[]
  budgets?: BudgetProgress[]
  total: number
  loading: boolean
  /** Opens this category's transactions. */
  onSelect: (categoryId: string, categoryName: string) => void
  onBudget: () => void
}) {
  const [open, setOpen] = useState(false)
  const rows = mergeCategories(data, budgets)

  return (
    <Card className="h-full">
      <OpenableHeader title="Kategori" onOpen={rows.length ? () => setOpen(true) : undefined} />
      <CardContent>
        {loading ? <Rows count={COMPACT_ROWS} /> : !rows.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <ul className="space-y-1">
            {rows.slice(0, COMPACT_ROWS).map(r => (
              <li key={r.id}>
                <SelectableRow onSelect={() => onSelect(r.id, r.name)}>
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="truncate text-sm">{r.name}</span>
                    <span className="shrink-0 text-xs tabular-nums">
                      <RupiahText amount={r.spent} className="text-sm" />
                      {r.budget && <> · <Remaining budget={r.budget} /></>}
                    </span>
                  </div>
                  <BudgetBar row={r} />
                </SelectableRow>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
      <DetailDialog open={open} onOpenChange={setOpen} title="Kategori" info="Persen adalah porsi dari total pengeluaran. Bar menunjukkan anggaran yang terpakai.">
        <ul className="space-y-2">
          {rows.map(r => (
            <li key={r.id}>
              <SelectableRow onSelect={() => { setOpen(false); onSelect(r.id, r.name) }}>
                <div className="flex items-baseline justify-between gap-3 text-sm">
                  <span className="truncate">{r.name}</span>
                  <span className="shrink-0 tabular-nums">
                    <RupiahText amount={r.spent} />
                    <span className="text-muted-foreground"> · {total > 0 ? Math.round((r.spent / total) * 100) : 0}%</span>
                  </span>
                </div>
                <BudgetBar row={r} />
                {r.budget && (
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {cappedPercent(r.budget.percentage_used)} dari <RupiahText amount={r.budget.planned_amount} /> · <Remaining budget={r.budget} />
                  </p>
                )}
              </SelectableRow>
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" className="h-11 sm:h-9 sm:w-fit" onClick={() => { setOpen(false); onBudget() }}>Atur anggaran</Button>
      </DetailDialog>
    </Card>
  )
}
