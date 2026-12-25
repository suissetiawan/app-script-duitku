import { useState } from 'react'
import { CircleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Empty, Rows, SelectableRow } from '@/components/BreakdownCards'
import { DetailDialog, OpenableHeader } from '@/components/DetailDialog'
import { RupiahText } from '@/components/RupiahText'
import { InfoTip } from '@/components/settings/shared'
import { cappedPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { AccountAmount, AccountBudget, AccountBudgetCategory, BudgetStatus } from '@/lib/types'

const STATUS_TEXT: Record<BudgetStatus, string> = {
  over: 'Lewat',
  watch: 'Perlu dijaga',
  on_track: 'On track',
  no_budget: 'Tanpa anggaran'
}
const STATUS_COLOR: Record<BudgetStatus, string> = {
  over: 'text-destructive',
  watch: 'text-warning',
  on_track: 'text-muted-foreground',
  no_budget: 'text-muted-foreground'
}
const BAR_COLOR: Record<BudgetStatus, string> = {
  over: '[&_[data-slot=progress-indicator]]:bg-destructive',
  watch: '[&_[data-slot=progress-indicator]]:bg-warning',
  on_track: '',
  no_budget: ''
}

/** Status word plus what is left of the budget. */
function StatusLine({ status, remaining }: { status: BudgetStatus; remaining: number }) {
  return (
    <span className={cn('tabular-nums', STATUS_COLOR[status])}>
      {STATUS_TEXT[status]}
      {status === 'over' && <> <RupiahText amount={-remaining} /></>}
      {(status === 'watch' || status === 'on_track') && <>, sisa <RupiahText amount={remaining} /></>}
    </span>
  )
}

function AccountRows({ rows, onOpen }: {
  rows: AccountBudget[]
  onOpen: (accountId: string) => void
}) {
  return (
    <ul className="space-y-3">
      {rows.map(a => (
        <li key={a.account_id}>
          <SelectableRow onSelect={() => onOpen(a.account_id)}>
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span className="truncate">{a.account_name}</span>
              <span className="shrink-0 tabular-nums">
                <RupiahText amount={a.amount} /> <span className="text-muted-foreground">· {a.share_pct}%</span>
              </span>
            </div>
            <Progress value={a.share_pct} aria-label={`${a.account_name} ${a.share_pct}%`} />
            {a.planned > 0 && (
              <p className="text-xs"><StatusLine status={a.status} remaining={a.remaining} /></p>
            )}
          </SelectableRow>
        </li>
      ))}
    </ul>
  )
}

function AllocatedRow({ c }: { c: AccountBudgetCategory }) {
  return (
    <li className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="truncate">{c.category_name}</span>
        <span className="shrink-0 text-xs"><StatusLine status={c.status} remaining={c.remaining} /></span>
      </div>
      {c.planned > 0 && (
        <Progress value={Math.min(100, c.used_pct)} aria-label={`${c.category_name} ${c.used_pct}%`} className={BAR_COLOR[c.status]} />
      )}
      <p className="text-xs text-muted-foreground tabular-nums">
        <RupiahText amount={c.spent_total} />
        {c.planned > 0 && <> dari <RupiahText amount={c.planned} /> · {cappedPercent(c.used_pct)}</>}
        {c.spent_elsewhere > 0 && <> · <RupiahText amount={c.spent_elsewhere} /> dari rekening lain</>}
      </p>
    </li>
  )
}

function OutsideRow({ c }: { c: AccountBudgetCategory }) {
  return (
    <li className="space-y-0.5">
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="truncate">{c.category_name}</span>
        <RupiahText amount={c.spent_here} className="shrink-0" />
      </div>
      <p className="text-xs">
        <StatusLine status={c.status} remaining={c.remaining} />
        {c.budget_account_name && <span className="text-muted-foreground"> · alokasi {c.budget_account_name}</span>}
      </p>
    </li>
  )
}

function AccountDetail({ account: a, onTransactions, onAllocate }: {
  account: AccountBudget
  onTransactions: () => void
  onAllocate: () => void
}) {
  return (
    <div className="min-w-0 space-y-6">
      <div>
        <p className="text-xs text-muted-foreground">Pengeluaran</p>
        <p className="text-2xl font-semibold tabular-nums"><RupiahText amount={a.amount} /></p>
      </div>
      {a.allocated.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-1">
              <h3 className="text-sm font-semibold">Alokasi anggaran</h3>
              <InfoTip label="Alokasi anggaran">Terpakai dihitung dari semua rekening, jadi angkanya sama dengan kartu Anggaran.</InfoTip>
            </div>
            {a.planned > 0 && (
              <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                <RupiahText amount={a.used} /> dari <RupiahText amount={a.planned} />
              </span>
            )}
          </div>
          <ul className="space-y-4">{a.allocated.map(c => <AllocatedRow key={c.category_id} c={c} />)}</ul>
        </section>
      )}
      {a.outside.length > 0 && (
        <section className="space-y-3">
          <h3 className="text-sm font-semibold">{a.allocated.length ? 'Di luar alokasi' : 'Dipakai untuk'}</h3>
          <ul className="space-y-3">{a.outside.map(c => <OutsideRow key={c.category_id} c={c} />)}</ul>
        </section>
      )}
      <div className="flex flex-wrap gap-2">
        {a.amount > 0 && (
          <Button type="button" className="h-11 sm:h-8" onClick={onTransactions}>Lihat transaksi</Button>
        )}
        <Button type="button" variant="outline" className="h-11 sm:h-8" onClick={onAllocate}>Atur alokasi</Button>
      </div>
    </div>
  )
}

/** Until the backend sends account_budgets, show the plain per-account totals. */
function fromAmounts(rows: AccountAmount[] = []): AccountBudget[] {
  return rows.map(r => ({ ...r, planned: 0, used: 0, remaining: 0, used_pct: 0, status: 'no_budget', allocated: [], outside: [] }))
}

const SHOWN = 3
/** One hue, strongest for the largest account, so the bar stays calm. */
const SEGMENTS = ['bg-primary', 'bg-primary/60', 'bg-primary/35', 'bg-foreground/15']

interface Segment { id: string; name: string; pct: number; over: boolean }

/** The three largest accounts; the rest become "Lainnya". */
function segments(rows: AccountBudget[]): Segment[] {
  const used = rows.filter(a => a.amount > 0 || a.status === 'over')
  const top = used.slice(0, SHOWN).map(a => ({ id: a.account_id, name: a.account_name, pct: a.share_pct, over: a.status === 'over' }))
  const rest = used.slice(SHOWN)
  if (!rest.length) return top
  return [...top, { id: 'rest', name: 'Lainnya', pct: Math.max(0, 100 - top.reduce((s, a) => s + a.pct, 0)), over: rest.some(a => a.status === 'over') }]
}

/**
 * Spending per paying account (transfers and reversals excluded) as one bar. Amounts,
 * budgets and the transactions of one account open from the arrow.
 */
export function AccountCard({ budgets, amounts, loading, onTransactions, onAllocate }: {
  budgets?: AccountBudget[]
  amounts?: AccountAmount[]
  loading: boolean
  onTransactions: (accountId: string, accountName: string) => void
  onAllocate: () => void
}) {
  const [listOpen, setListOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const rows = budgets ?? fromAmounts(amounts)
  const detail = rows.find(a => a.account_id === detailId)
  const parts = segments(rows)

  function openDetail(id: string) {
    setListOpen(false)
    setDetailId(id)
    setDetailOpen(true)
  }

  return (
    <Card className="h-full">
      <OpenableHeader title="Per rekening" onOpen={rows.length ? () => setListOpen(true) : undefined} />
      <CardContent>
        {loading ? <Rows count={2} /> : !parts.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <div className="space-y-4">
            <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden>
              {parts.map((p, i) => p.pct > 0 && <span key={p.id} style={{ flexGrow: p.pct }} className={cn('basis-0', SEGMENTS[i])} />)}
            </div>
            <ul className="space-y-2">
              {parts.map((p, i) => (
                <li key={p.id} className="flex items-center gap-2 text-sm">
                  <span aria-hidden className={cn('size-2 shrink-0 rounded-full', SEGMENTS[i])} />
                  <span className="truncate">{p.name}</span>
                  {p.over && <CircleAlert role="img" aria-label="Lewat anggaran" className="size-3.5 shrink-0 text-destructive" />}
                  <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">{p.pct}%</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
      <DetailDialog open={listOpen} onOpenChange={setListOpen} title="Per rekening">
        <AccountRows rows={rows} onOpen={openDetail} />
      </DetailDialog>
      <DetailDialog open={detailOpen && !!detail} onOpenChange={setDetailOpen} title={detail?.account_name ?? ''}>
        {detail && (
          <AccountDetail
            account={detail}
            onTransactions={() => { setDetailOpen(false); onTransactions(detail.account_id, detail.account_name) }}
            onAllocate={() => { setDetailOpen(false); onAllocate() }}
          />
        )}
      </DetailDialog>
    </Card>
  )
}
