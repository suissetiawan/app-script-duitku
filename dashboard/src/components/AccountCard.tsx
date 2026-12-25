import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { COMPACT_ROWS, Empty, Rows, SelectableRow } from '@/components/BreakdownCards'
import { DetailDialog, ViewAllButton } from '@/components/DetailDialog'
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

function AccountRows({ rows, selectedId, onOpen }: {
  rows: AccountBudget[]
  selectedId?: string | null
  onOpen: (accountId: string) => void
}) {
  return (
    <ul className="space-y-3">
      {rows.map(a => (
        <li key={a.account_id}>
          <SelectableRow active={selectedId === a.account_id} onSelect={() => onOpen(a.account_id)}>
            <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
              <span className="truncate">{a.account_name}</span>
              <span className="shrink-0 tabular-nums">
                <RupiahText amount={a.amount} /> <span className="text-muted-foreground">· {a.share_pct}%</span>
              </span>
            </div>
            <Progress value={a.share_pct} aria-label={`${a.account_name} ${a.share_pct}%`} />
            {a.planned > 0 && (
              <p className="text-[13px] sm:text-xs"><StatusLine status={a.status} remaining={a.remaining} /></p>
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
      <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
        <span className="truncate">{c.category_name}</span>
        <span className="shrink-0 text-[13px] sm:text-xs"><StatusLine status={c.status} remaining={c.remaining} /></span>
      </div>
      {c.planned > 0 && (
        <Progress value={Math.min(100, c.used_pct)} aria-label={`${c.category_name} ${c.used_pct}%`} className={BAR_COLOR[c.status]} />
      )}
      <p className="text-[13px] text-muted-foreground tabular-nums sm:text-xs">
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
      <div className="flex items-baseline justify-between gap-3 text-[15px] sm:text-sm">
        <span className="truncate">{c.category_name}</span>
        <RupiahText amount={c.spent_here} className="shrink-0" />
      </div>
      <p className="text-[13px] sm:text-xs">
        <StatusLine status={c.status} remaining={c.remaining} />
        {c.budget_account_name && <span className="text-muted-foreground"> · alokasi {c.budget_account_name}</span>}
      </p>
    </li>
  )
}

function AccountDetail({ account: a, filtered, onFilter, onAllocate }: {
  account: AccountBudget
  filtered: boolean
  onFilter: () => void
  onAllocate: () => void
}) {
  return (
    <div className="min-w-0 space-y-6">
      <div>
        <p className="text-[13px] text-muted-foreground sm:text-xs">Pengeluaran</p>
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
              <span className="shrink-0 text-[13px] text-muted-foreground tabular-nums sm:text-xs">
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
          <Button type="button" className="h-11 sm:h-8" onClick={onFilter}>{filtered ? 'Hapus filter' : 'Lihat transaksi'}</Button>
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

/**
 * Spending per paying account and the budgets allocated to it (transfers and reversals excluded).
 * The bar is the account's share of spending; the line below it is the budget status.
 */
export function AccountCard({ budgets, amounts, loading, selectedId, onSelect, onAllocate }: {
  budgets?: AccountBudget[]
  amounts?: AccountAmount[]
  loading: boolean
  selectedId?: string | null
  onSelect: (accountId: string, accountName: string) => void
  onAllocate: () => void
}) {
  const [listOpen, setListOpen] = useState(false)
  const [detailOpen, setDetailOpen] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const rows = budgets ?? fromAmounts(amounts)
  const detail = rows.find(a => a.account_id === detailId)

  function openDetail(id: string) {
    setListOpen(false)
    setDetailId(id)
    setDetailOpen(true)
  }

  return (
    <Card className="h-full">
      <CardHeader>
        <CardTitle className="text-base sm:text-sm">Per rekening</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        {loading ? <Rows /> : !rows.length ? <Empty>Belum ada pengeluaran.</Empty> : (
          <AccountRows rows={rows.slice(0, COMPACT_ROWS)} selectedId={selectedId} onOpen={openDetail} />
        )}
        {rows.length > COMPACT_ROWS && <div className="mt-auto"><ViewAllButton onClick={() => setListOpen(true)} /></div>}
      </CardContent>
      <DetailDialog open={listOpen} onOpenChange={setListOpen} title="Per rekening">
        <AccountRows rows={rows} selectedId={selectedId} onOpen={openDetail} />
      </DetailDialog>
      <DetailDialog open={detailOpen && !!detail} onOpenChange={setDetailOpen} title={detail?.account_name ?? ''}>
        {detail && (
          <AccountDetail
            account={detail}
            filtered={selectedId === detail.account_id}
            onFilter={() => { setDetailOpen(false); onSelect(detail.account_id, detail.account_name) }}
            onAllocate={() => { setDetailOpen(false); onAllocate() }}
          />
        )}
      </DetailDialog>
    </Card>
  )
}
