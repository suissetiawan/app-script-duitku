import { useState } from 'react'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { DetailDialog, ViewAllButton } from '@/components/DetailDialog'
import { RupiahText } from '@/components/RupiahText'
import { cappedPercent } from '@/lib/format'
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

function SelectableRow({
  active,
  onSelect,
  children
}: {
  active: boolean
  onSelect?: () => void
  children: React.ReactNode
}) {
  if (!onSelect) return <div className="space-y-1.5">{children}</div>
  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={active}
      onClick={onSelect}
      onKeyDown={e => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onSelect()
        }
      }}
      className={cn(
        'w-full cursor-pointer space-y-1.5 rounded-lg px-2 py-1.5 -mx-2 text-left transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
        active && 'bg-primary/10 ring-1 ring-primary/30'
      )}
    >
      {children}
    </div>
  )
}

function CategoryRows({ rows, total, selectedId, onSelect }: {
  rows: CategoryAmount[]
  total: number
  selectedId?: string | null
  onSelect?: (categoryId: string, categoryName: string) => void
}) {
  return (
    <ul className="space-y-3">
      {rows.map(c => {
        const pct = total > 0 ? Math.round((c.amount / total) * 100) : 0
        return (
          <li key={c.category_id}>
            <SelectableRow
              active={selectedId === c.category_id}
              onSelect={onSelect ? () => onSelect(c.category_id, c.category_name) : undefined}
            >
              <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
                <span className="truncate">{c.category_name}</span>
                <span className="shrink-0 tabular-nums">
                  <RupiahText amount={c.amount} /> <span className="text-muted-foreground">· {pct}%</span>
                </span>
              </div>
              <Progress value={pct} aria-label={`${c.category_name} ${pct}%`} />
            </SelectableRow>
          </li>
        )
      })}
    </ul>
  )
}

/** Expense per category (carousel card): top rows, the rest in "Lihat semua". Tap a row to filter the transactions. */
export function CategoryCard({
  data, total, loading, selectedId, onSelect
}: {
  data?: CategoryAmount[]
  total: number
  loading: boolean
  selectedId?: string | null
  onSelect?: (categoryId: string, categoryName: string) => void
}) {
  const [open, setOpen] = useState(false)
  const more = (data?.length ?? 0) > COMPACT_ROWS
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Per kategori</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {loading ? <Rows /> : !data?.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <CategoryRows rows={data.slice(0, COMPACT_ROWS)} total={total} selectedId={selectedId} onSelect={onSelect} />
        )}
        {more && <div className="mt-auto"><ViewAllButton onClick={() => setOpen(true)} /></div>}
      </CardContent>
      <DetailDialog open={open} onOpenChange={setOpen} title="Per kategori">
        <CategoryRows
          rows={data ?? []}
          total={total}
          selectedId={selectedId}
          onSelect={onSelect ? (id, name) => { onSelect(id, name); setOpen(false) } : undefined}
        />
      </DetailDialog>
    </Card>
  )
}

/** How many rows a carousel card shows before "Lihat semua". */
const COMPACT_ROWS = 3

function AccountRows({ rows, selectedId, onSelect }: {
  rows: AccountAmount[]
  selectedId?: string | null
  onSelect?: (accountId: string, accountName: string) => void
}) {
  return (
    <ul className="space-y-3">
      {rows.map(a => (
        <li key={a.account_id}>
          <SelectableRow
            active={selectedId === a.account_id}
            onSelect={onSelect ? () => onSelect(a.account_id, a.account_name) : undefined}
          >
            <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
              <span className="truncate">{a.account_name}</span>
              <span className="shrink-0 tabular-nums">
                <RupiahText amount={a.amount} /> <span className="text-muted-foreground">· {a.share_pct}%</span>
              </span>
            </div>
            <Progress value={a.share_pct} aria-label={`${a.account_name} ${a.share_pct}%`} />
          </SelectableRow>
        </li>
      ))}
    </ul>
  )
}

/** Expense per paying account; transfers and reversals excluded. Tap a row to filter the transactions. */
export function AccountCard({
  data, loading, selectedId, onSelect
}: {
  data?: AccountAmount[]
  loading: boolean
  selectedId?: string | null
  onSelect?: (accountId: string, accountName: string) => void
}) {
  const [open, setOpen] = useState(false)
  const more = (data?.length ?? 0) > COMPACT_ROWS
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Per rekening</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {loading ? <Rows /> : !data?.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <AccountRows rows={data.slice(0, COMPACT_ROWS)} selectedId={selectedId} onSelect={onSelect} />
        )}
        {more && <div className="mt-auto"><ViewAllButton onClick={() => setOpen(true)} /></div>}
      </CardContent>
      <DetailDialog open={open} onOpenChange={setOpen} title="Per rekening">
        <AccountRows
          rows={data ?? []}
          selectedId={selectedId}
          onSelect={onSelect ? (id, name) => { onSelect(id, name); setOpen(false) } : undefined}
        />
      </DetailDialog>
    </Card>
  )
}

/** Compact view: name, one short status, a thin bar. Percentages and totals live in "Lihat semua". */
function BudgetSummaryRows({ rows }: { rows: BudgetProgress[] }) {
  return (
    <ul className="space-y-4">
      {rows.map(b => (
        <li key={b.budget_id} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
            <span className="truncate">{b.category_name}</span>
            <span className={cn('shrink-0 text-[13px] tabular-nums sm:text-xs', b.is_over_budget ? 'text-destructive' : 'text-muted-foreground')}>
              {b.remaining_amount >= 0
                ? <>sisa <RupiahText amount={b.remaining_amount} /></>
                : <>lebih <RupiahText amount={-b.remaining_amount} /></>}
            </span>
          </div>
          <Progress
            value={Math.min(100, b.percentage_used)}
            aria-label={b.category_name}
            className={cn(b.is_over_budget && '[&_[data-slot=progress-indicator]]:bg-destructive')}
          />
        </li>
      ))}
    </ul>
  )
}

/** Full detail, shown in the dialog. */
function BudgetRows({ rows }: { rows: BudgetProgress[] }) {
  return (
    <ul className="space-y-4">
      {rows.map(b => (
        <li key={b.budget_id} className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
            <span className="truncate">{b.category_name}</span>
            <span className={cn('shrink-0 tabular-nums', b.is_over_budget && 'text-destructive')}>
              {cappedPercent(b.percentage_used)}
            </span>
          </div>
          <Progress
            value={Math.min(100, b.percentage_used)}
            aria-label={`${b.category_name} ${b.percentage_used}%`}
            className={cn(b.is_over_budget && '[&_[data-slot=progress-indicator]]:bg-destructive')}
          />
          <p className="text-[13px] text-muted-foreground tabular-nums sm:text-xs">
            <RupiahText amount={b.actual_spending} /> dari <RupiahText amount={b.planned_amount} />
            {' · '}
            {b.remaining_amount >= 0
              ? <>sisa <RupiahText amount={b.remaining_amount} /></>
              : <>lebih <RupiahText amount={-b.remaining_amount} /></>}
          </p>
        </li>
      ))}
    </ul>
  )
}

/** Budgets, fullest first, so the ones that need attention are in the compact view. */
export function BudgetCard({ data, loading }: { data?: BudgetProgress[]; loading: boolean }) {
  const [open, setOpen] = useState(false)
  const sorted = [...(data ?? [])].sort((a, b) => b.percentage_used - a.percentage_used)
  const more = sorted.length > COMPACT_ROWS
  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Anggaran</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {loading ? <Rows count={2} /> : !sorted.length ? <Empty>Belum ada anggaran.</Empty> : (
          <BudgetSummaryRows rows={sorted.slice(0, COMPACT_ROWS)} />
        )}
        {more && <div className="mt-auto"><ViewAllButton onClick={() => setOpen(true)} /></div>}
      </CardContent>
      <DetailDialog open={open} onOpenChange={setOpen} title="Anggaran">
        <BudgetRows rows={sorted} />
      </DetailDialog>
    </Card>
  )
}
