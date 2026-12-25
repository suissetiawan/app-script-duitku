import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { DetailDialog, OpenableHeader } from '@/components/DetailDialog'
import { Progress } from '@/components/ui/progress'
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
    <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', STATUS_TONE[bill.status], className)}>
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
 * Tagihan kartu: what is due, when, and how much of it is paid. The cycle and total debt open
 * from the arrow. A read-only view over transactions: repayments are transfers, so nothing here
 * adds to Pengeluaran.
 */
export function CreditCardBillCard({ bills, onSetup }: Props) {
  const [open, setOpen] = useState(false)
  const bill = bills.cards[0]
  if (!bill) return null

  const owing = bill.remaining_statement > 0
  const paid = bill.paid_since_statement
  const paidPct = bill.statement_amount > 0 ? Math.min(100, Math.floor((paid * 100) / bill.statement_amount)) : 0
  const hero = bill.configured ? (owing ? bill.remaining_statement : bill.running_amount) : bill.total_outstanding
  const when = !bill.configured
    ? 'Utang kartu'
    : owing
      ? (bill.due_date ? `Jatuh tempo ${shortDate(bill.due_date)}` : 'Sisa tagihan')
      : `Berjalan${bill.next_statement_date ? `, cetak ${shortDate(bill.next_statement_date)}` : ''}`

  return (
    <Card className="h-full">
      <OpenableHeader title="Tagihan kartu" onOpen={() => setOpen(true)} />
      <CardContent className="flex flex-1 flex-col">
        <div className="flex items-center justify-between gap-3">
          <p className="text-2xl font-semibold tracking-tight tabular-nums"><RupiahText amount={hero} /></p>
          <StatusChip bill={bill} />
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{bills.cards.length > 1 && `${bill.account_name} · `}{when}</p>
        {bill.configured && bill.statement_amount > 0 && (
          <div className="mt-auto pt-4">
            <Progress value={paidPct} aria-label={`Tagihan terbayar ${paidPct}%`} />
            <div className="mt-2 flex justify-between gap-2 text-xs text-muted-foreground tabular-nums">
              <span>Dibayar <RupiahText amount={paid} /></span>
              {owing && <span>Siklus ini <RupiahText amount={bill.cycle_charges ?? bill.running_amount} /></span>}
            </div>
          </div>
        )}
      </CardContent>

      <DetailDialog
        open={open}
        onOpenChange={setOpen}
        title="Tagihan kartu"
        info="Dihitung dari pembelian dengan kartu. Pelunasan dicatat sebagai transfer ke akun kartu, jadi tidak dihitung sebagai pengeluaran dua kali."
      >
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
