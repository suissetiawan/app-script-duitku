import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CalendarDays, ChevronRight, Receipt, type LucideIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { DetailDialog } from '@/components/DetailDialog'
import { RupiahText } from '@/components/RupiahText'
import { InfoTip } from '@/components/settings/shared'
import { api } from '@/lib/api'
import { shortDate } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { CreditCardBill, CreditCardBills, CreditCardStatus, Overview } from '@/lib/types'

/**
 * Credit-card bills for the dashboard. `undefined` while loading; the card is only
 * rendered once at least one active credit card exists. They come with the overview and
 * are only loaded separately when it arrived without them.
 */
export function useCreditCardBills(token: string | null, enabled: boolean, overview: Overview | undefined, onError: (err: unknown, title: string) => void) {
  const [bills, setBills] = useState<CreditCardBills>()
  const onErrorRef = useRef(onError)
  useEffect(() => { onErrorRef.current = onError }, [onError])

  useEffect(() => {
    if (!enabled || !token || !overview) return
    if (overview.card_bills) {
      setBills(overview.card_bills)
      return
    }
    let stale = false
    api.creditCards(token)
      .then(data => { if (!stale) setBills(data) })
      .catch(err => { if (!stale) onErrorRef.current(err, 'Gagal memuat tagihan kartu') })
    return () => { stale = true }
  }, [token, enabled, overview])

  return bills
}

/** "Besok", "3 hari lagi", "Lewat 2 hari": when the bill is due. */
export function dueText(daysToDue: number | null): string {
  if (daysToDue === null) return ''
  if (daysToDue < 0) return `Lewat ${-daysToDue} hari`
  if (daysToDue === 0) return 'Hari ini'
  if (daysToDue === 1) return 'Besok'
  return `${daysToDue} hari lagi`
}

const STATUS_TONE: Record<CreditCardStatus, string> = {
  unconfigured: 'bg-muted text-muted-foreground',
  paid: 'bg-primary/10 text-primary',
  upcoming: 'bg-muted text-muted-foreground',
  due_soon: 'bg-warning/15 text-warning',
  overdue: 'bg-destructive/15 text-destructive'
}

function chipText(c: CreditCardBill): string {
  if (c.status === 'unconfigured') return 'Belum diatur'
  if (c.status === 'paid') return c.statement_amount > 0 ? 'Lunas' : 'Aman'
  return dueText(c.days_to_due) || 'Belum lunas'
}

function StatusChip({ bill, className }: { bill: CreditCardBill; className?: string }) {
  return (
    <span className={cn('rounded-full px-2.5 py-0.5 text-[13px] font-medium whitespace-nowrap sm:text-xs', STATUS_TONE[bill.status], className)}>
      {chipText(bill)}
    </span>
  )
}

function Row({ label, value, strong, tone }: { label: ReactNode; value: ReactNode; strong?: boolean; tone?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className={cn('tabular-nums', strong && 'font-semibold', tone)}>{value}</span>
    </div>
  )
}

function BillDetail({ bill, today, onSetup }: { bill: CreditCardBill; today: string; onSetup?: () => void }) {
  if (!bill.configured) {
    return (
      <section className="space-y-2 rounded-lg border p-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">{bill.account_name}</h3>
          <StatusChip bill={bill} />
        </div>
        <Row label="Utang kartu" value={<RupiahText amount={bill.total_outstanding} />} strong />
        {onSetup && <Button type="button" variant="outline" size="sm" onClick={onSetup}>Atur tanggal tagihan</Button>}
      </section>
    )
  }
  const tone = bill.status === 'overdue' ? 'text-destructive' : bill.status === 'due_soon' ? 'text-warning' : undefined
  return (
    <section className="space-y-2 rounded-lg border p-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">{bill.account_name}</h3>
        <StatusChip bill={bill} />
      </div>
      <Row label={`Tagihan ${bill.last_statement_date ? shortDate(bill.last_statement_date) : ''}`.trim()} value={<RupiahText amount={bill.statement_amount} />} />
      {bill.paid_since_statement > 0 && <Row label="Sudah dibayar" value={<RupiahText amount={bill.paid_since_statement} />} />}
      <Row label="Sisa tagihan" value={<RupiahText amount={bill.remaining_statement} />} strong tone={tone} />
      {bill.due_date && <Row label="Jatuh tempo" value={`${shortDate(bill.due_date)}${bill.remaining_statement > 0 ? ` · ${dueText(bill.days_to_due)}` : ''}`} />}
      <div className="space-y-1 border-t pt-2">
        {bill.cycle_start_date && (
          <p className="text-xs text-muted-foreground">
            {shortDate(bill.cycle_start_date)} – {shortDate(today)}
          </p>
        )}
        <Row label="Belanja siklus ini" value={<RupiahText amount={bill.cycle_charges ?? bill.running_amount} />} />
        {(bill.prior_credit ?? 0) > 0 && (
          <Row label="Saldo lebih lalu" value={<>−<RupiahText amount={bill.prior_credit ?? 0} /></>} />
        )}
        {(bill.paid_early ?? 0) > 0 && (
          <Row label="Dibayar duluan" value={<>−<RupiahText amount={bill.paid_early ?? 0} /></>} />
        )}
        <Row
          label={
            <span className="inline-flex items-center gap-1">
              {`Est. tagihan${bill.next_statement_date ? ` ${shortDate(bill.next_statement_date)}` : ''}`}
              <InfoTip label="Perhitungan tagihan berikutnya">
                Pembelian setelah tanggal cetak terakhir s.d. hari ini, dikurangi pembayaran duluan atau saldo lebih sebelum tanggal cetak berikutnya.
              </InfoTip>
            </span>
          }
          value={<RupiahText amount={bill.running_amount} />}
          strong
        />
        {(bill.overpaid_amount ?? 0) > 0 && (
          <Row label="Lebih bayar" value={<RupiahText amount={bill.overpaid_amount ?? 0} />} />
        )}
        <Row label="Total utang kartu" value={<RupiahText amount={bill.total_outstanding} />} strong />
      </div>
    </section>
  )
}

interface Props {
  bills: CreditCardBills
  /** Opens Pengaturan so the owner can set the statement day. */
  onSetup?: () => void
}

/**
 * Tagihan kartu: what is still due on the printed statement, when, and what has been
 * charged since. A read-only view over transactions: repayments are transfers, so
 * nothing here adds to Pengeluaran.
 */
export function CreditCardBillCard({ bills, onSetup }: Props) {
  const [open, setOpen] = useState(false)
  const bill = bills.cards[0]
  if (!bill) return null

  const owing = bill.remaining_statement > 0
  const paidPct = bill.statement_amount > 0 ? Math.round((bill.paid_since_statement / bill.statement_amount) * 100) : 0
  const hero = bill.configured ? (owing ? bill.remaining_statement : bill.running_amount) : bill.total_outstanding
  const caption = !bill.configured
    ? `Utang kartu · ${bill.account_name}`
    : owing
      ? `Sisa tagihan · ${bill.account_name}`
      : `Est. tagihan${bill.next_statement_date ? ` ${shortDate(bill.next_statement_date)}` : ''} · ${bill.account_name}`
  const hasCycleBreakdown = bill.configured && !owing && ((bill.cycle_charges ?? 0) > 0 || (bill.paid_early ?? 0) > 0 || (bill.prior_credit ?? 0) > 0)
  const heroTone = bill.status === 'overdue' ? 'text-destructive' : bill.status === 'due_soon' ? 'text-warning' : ''

  const facts: { Icon: LucideIcon; value: ReactNode; label: string }[] = []
  if (bill.configured) {
    if (owing) facts.push({ Icon: Receipt, value: <RupiahText amount={bill.running_amount} />, label: 'Berjalan' })
    else facts.push({ Icon: Receipt, value: <RupiahText amount={bill.total_outstanding} />, label: 'Total utang' })
    if (bill.due_date && owing) facts.push({ Icon: CalendarDays, value: shortDate(bill.due_date), label: 'Jatuh tempo' })
    else if (bill.next_statement_date) facts.push({ Icon: CalendarDays, value: shortDate(bill.next_statement_date), label: 'Cetak berikutnya' })
  }

  return (
    <Card className="h-full">
      <CardHeader className="flex flex-row items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <CardTitle className="text-base sm:text-sm">Tagihan kartu</CardTitle>
          <InfoTip label="Tagihan kartu">
            Dihitung dari pembelian dengan kartu. Pelunasan dicatat sebagai transfer ke akun kartu, jadi tidak dihitung sebagai pengeluaran dua kali.
          </InfoTip>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <StatusChip bill={bill} />
          <Button type="button" variant="ghost" size="icon-sm" aria-label="Lihat semua" onClick={() => setOpen(true)} className="-mr-1 text-muted-foreground">
            <ChevronRight />
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-4">
        <div className="space-y-2">
          <div className="space-y-0.5">
            <p className={cn('text-2xl font-semibold tabular-nums tracking-tight', heroTone)}>
              <RupiahText amount={hero} />
            </p>
            <p className="truncate text-[13px] text-muted-foreground sm:text-xs">{caption}</p>
          </div>
          {bill.configured && owing && bill.paid_since_statement > 0 && (
            <div className="flex items-center gap-2">
              <Progress value={Math.min(100, paidPct)} aria-label={`Sudah dibayar ${paidPct}% dari tagihan`} className="flex-1" />
              <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground sm:text-xs">{paidPct}%</span>
            </div>
          )}
          {hasCycleBreakdown && (
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[13px] text-muted-foreground sm:text-xs">
              <span className="tabular-nums">
                Belanja <RupiahText amount={bill.cycle_charges ?? 0} />
              </span>
              {(bill.paid_early ?? 0) > 0 && (
                <span className="tabular-nums">
                  · Dibayar <RupiahText amount={bill.paid_early ?? 0} />
                </span>
              )}
              {(bill.prior_credit ?? 0) > 0 && (
                <span className="tabular-nums">
                  · Saldo lebih <RupiahText amount={bill.prior_credit ?? 0} />
                </span>
              )}
              {(bill.overpaid_amount ?? 0) > 0 && (
                <span className="tabular-nums text-primary">
                  · Lebih <RupiahText amount={bill.overpaid_amount ?? 0} />
                </span>
              )}
            </div>
          )}
          {!bill.configured && onSetup && (
            <button type="button" onClick={onSetup} className="text-[13px] font-medium text-primary underline-offset-4 hover:underline sm:text-xs">
              Atur tanggal tagihan
            </button>
          )}
        </div>
        {facts.length > 0 && (
          <div className="mt-auto grid divide-x border-t pt-3" style={{ gridTemplateColumns: `repeat(${facts.length}, minmax(0, 1fr))` }}>
            {facts.map(({ Icon, value, label }) => (
              <div key={label} className="flex min-w-0 items-center gap-2.5 px-3 first:pl-0 last:pr-0">
                <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-[15px] font-semibold tabular-nums sm:text-sm">{value}</p>
                  <p className="truncate text-[13px] text-muted-foreground sm:text-xs">{label}</p>
                </div>
              </div>
            ))}
          </div>
        )}
      </CardContent>

      <DetailDialog open={open} onOpenChange={setOpen} title="Tagihan kartu">
        <div className="space-y-3">
          {bills.cards.length > 1 && (
            <div className="space-y-0.5">
              <p className="text-2xl font-semibold tabular-nums"><RupiahText amount={bills.totals.total_outstanding} /></p>
              <p className="text-xs text-muted-foreground">Total semua kartu</p>
            </div>
          )}
          {bills.cards.map(c => (
            <BillDetail key={c.account_id} bill={c} today={bills.today} onSetup={onSetup ? () => { setOpen(false); onSetup() } : undefined} />
          ))}
        </div>
      </DetailDialog>
    </Card>
  )
}
