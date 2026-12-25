import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from 'react'
import { ChevronLeft, ChevronRight, Plus, Search, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RupiahText } from '@/components/RupiahText'
import { NumiMascot } from '@/components/brand'
import { SelectableRow } from '@/components/BreakdownCards'
import { DetailDialog } from '@/components/DetailDialog'
import { LoadError } from '@/components/LoadError'
import { PageHeading } from '@/components/PageHeading'
import { StatStrip } from '@/components/StatStrip'
import { api } from '@/lib/api'
import { debtStatus, isOpenDebt } from '@/lib/debts'
import { shortDate } from '@/lib/format'
import { paginate } from '@/lib/pagination'
import { usePageData } from '@/lib/usePageData'
import { cn } from '@/lib/utils'
import type { DebtInput, DebtPaymentInput, DebtRecord, DebtsView } from '@/lib/types'
import { DebtPaymentDialog } from './DebtPaymentDialog'

type DebtFilter = 'open' | 'receivable' | 'payable' | 'history'
const PAGE_SIZE = 10

interface Props {
  token: string
  refreshRef?: MutableRefObject<(() => Promise<void>) | null>
  onAdd: () => void
  onError: (err: unknown, title: string) => void
}

function localTodayYmd() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

const typeLabel = (d: DebtRecord) => (d.debt_type === 'receivable' ? 'Piutang' : 'Utang')

function DebtDetail({ debt: d, today, onPay, onCancel }: { debt: DebtRecord; today: string; onPay: () => void; onCancel: () => void }) {
  const open = isOpenDebt(d)
  const pct = d.principal_amount > 0 ? Math.min(100, Math.floor((d.paid_amount * 100) / d.principal_amount)) : 0
  const status = debtStatus(d, today)
  const facts = [
    { label: 'Keterangan', value: d.description },
    { label: 'Jatuh tempo', value: d.due_date ? shortDate(d.due_date) : '' },
    { label: 'Catatan', value: d.notes }
  ].filter(f => f.value)

  return (
    <div className="min-w-0 space-y-5 text-sm">
      <div>
        <p className="text-xs text-muted-foreground">
          {open ? `Sisa ${typeLabel(d).toLowerCase()}` : typeLabel(d)}
          {(status.urgent || !open) && <> · <span className={cn(status.urgent && 'text-destructive')}>{status.text}</span></>}
        </p>
        <p className="text-2xl font-semibold tabular-nums"><RupiahText amount={open ? d.remaining_amount : d.principal_amount} /></p>
        {open && d.paid_amount > 0 && (
          <div className="mt-3 space-y-2">
            <Progress value={pct} aria-label={`Terbayar ${pct}%`} />
            <p className="text-xs text-muted-foreground tabular-nums">Dibayar <RupiahText amount={d.paid_amount} /> dari <RupiahText amount={d.principal_amount} /></p>
          </div>
        )}
      </div>
      {facts.length > 0 && (
        <dl className="space-y-2">
          {facts.map(f => (
            <div key={f.label} className="flex justify-between gap-4">
              <dt className="shrink-0 text-muted-foreground">{f.label}</dt>
              <dd className="min-w-0 text-right break-words">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      {d.payments.length > 0 && (
        <section className="space-y-2">
          <h3 className="font-semibold">Pembayaran</h3>
          <ul className="space-y-2">
            {d.payments.map(p => (
              <li key={p.payment_id} className="flex justify-between gap-4">
                <span className="truncate text-muted-foreground">{shortDate(p.date)}{p.notes ? ` · ${p.notes}` : ''}</span>
                <RupiahText amount={p.amount} className="shrink-0 tabular-nums" />
              </li>
            ))}
          </ul>
        </section>
      )}
      {open && (
        <div className="flex flex-wrap gap-2">
          <Button type="button" onClick={onPay}>Catat pembayaran</Button>
          <Button type="button" variant="ghost" className="text-destructive hover:text-destructive" onClick={onCancel}>Batalkan catatan</Button>
        </div>
      )}
    </div>
  )
}

export function DebtsPage({ token, refreshRef, onAdd, onError }: Props) {
  const [filter, setFilter] = useState<DebtFilter>('open')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [paying, setPaying] = useState<DebtRecord | null>(null)
  const [cancelling, setCancelling] = useState<DebtRecord | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [detailId, setDetailId] = useState<string | null>(null)
  const [detailOpen, setDetailOpen] = useState(false)

  const { data, loading, failed, updating, reload } = usePageData<DebtsView>({
    key: 'debts:all',
    fetch: () => api.debts(token),
    onError: err => onError(err, 'Gagal memuat utang & piutang')
  })
  const reloadAfterSave = useCallback(
    () => reload(err => onError(err, 'Sudah tersimpan, tapi catatan terbaru gagal dimuat')),
    [reload, onError]
  )

  useEffect(() => {
    if (refreshRef) refreshRef.current = () => reload()
    return () => { if (refreshRef) refreshRef.current = null }
  }, [refreshRef, reload])

  useEffect(() => { setPage(1) }, [filter, search])

  const today = localTodayYmd()
  const filtered = useMemo(() => {
    const all = data?.items ?? []
    const q = search.trim().toLowerCase()
    return all.filter(d => {
      const isOpen = isOpenDebt(d)
      if (filter === 'open' && !isOpen) return false
      if (filter === 'receivable' && (!isOpen || d.debt_type !== 'receivable')) return false
      if (filter === 'payable' && (!isOpen || d.debt_type !== 'payable')) return false
      if (filter === 'history' && isOpen) return false
      if (q) {
        const hay = `${d.counterparty} ${d.description} ${d.notes || ''}`.toLowerCase()
        if (!hay.includes(q)) return false
      }
      return true
    })
  }, [data, filter, search])

  const paged = paginate(filtered, page, PAGE_SIZE)
  const sum = data?.summary
  const detail = data?.items.find(d => d.debt_id === detailId)

  async function submitPayment(input: DebtPaymentInput) {
    const res = await api.recordDebtPayment(token, input)
    toast.success(res.debt.status === 'settled' ? 'Utang/piutang lunas ✨' : 'Pembayaran tercatat')
    void reloadAfterSave()
  }

  async function confirmCancel() {
    if (!cancelling) return
    setCancelBusy(true)
    try {
      await api.cancelDebt(token, cancelling.debt_id)
      toast.success('Catatan dibatalkan')
      setCancelling(null)
      void reloadAfterSave()
    } catch (err) {
      onError(err, 'Gagal membatalkan catatan')
    } finally {
      setCancelBusy(false)
    }
  }

  return (
    <div aria-busy={updating} className={cn('space-y-4 transition-opacity sm:space-y-5', updating && 'opacity-60')}>
      <PageHeading
        title="Utang & Piutang"
        info="Buku terpisah dari Pemasukan dan Pengeluaran bulanan supaya arus kas dan anggaran tetap akurat."
        action={(
          <Button size="lg" onClick={onAdd} className="hidden sm:inline-flex sm:h-10 sm:px-4">
            <Plus />
            Catat
          </Button>
        )}
      />

      {failed ? <LoadError onRetry={() => void reload()} /> : <>
      <StatStrip
        label="Ringkasan utang piutang"
        loading={loading && !data}
        items={[
          { label: 'Piutang', amount: sum?.total_receivable_open ?? 0 },
          { label: 'Utang', amount: sum?.total_payable_open ?? 0 },
          { label: 'Posisi bersih', amount: sum?.net_position ?? 0 }
        ]}
      />

      <Card className="pb-1">
        <CardHeader>
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-64">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={search}
                onChange={e => setSearch(e.target.value)}
                placeholder="Cari nama atau keterangan…"
                aria-label="Cari catatan utang piutang"
                className="pl-10 pr-9"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Hapus pencarian"
                  className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
            <Tabs value={filter} onValueChange={v => setFilter(v as DebtFilter)}>
              <TabsList className="w-full sm:w-fit">
                <TabsTrigger value="open">Aktif</TabsTrigger>
                <TabsTrigger value="receivable">Piutang</TabsTrigger>
                <TabsTrigger value="payable">Utang</TabsTrigger>
                <TabsTrigger value="history">Riwayat</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </CardHeader>

        <CardContent className="px-0">
          {loading && !data ? (
            <div className="space-y-3 px-(--card-spacing) pb-4">
              {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : paged.total === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground">
              <NumiMascot mood="happy" size={56} />
              {filter === 'history' ? 'Belum ada riwayat lunas.' : 'Belum ada catatan utang atau piutang.'}
            </div>
          ) : (
            <>
              <ul className="divide-y border-t">
                {paged.items.map(d => {
                  const status = debtStatus(d, today)
                  return (
                    <li key={d.debt_id} className={cn('px-(--card-spacing) py-1.5', d.status === 'cancelled' && 'opacity-60')}>
                      <SelectableRow onSelect={() => { setDetailId(d.debt_id); setDetailOpen(true) }}>
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                          <span className="truncate font-medium">{d.counterparty}</span>
                          <RupiahText amount={isOpenDebt(d) ? d.remaining_amount : d.principal_amount} className="shrink-0 font-medium tabular-nums" />
                        </div>
                        <div className="flex items-baseline justify-between gap-3 text-xs text-muted-foreground">
                          <span className="truncate">{typeLabel(d)}{d.description && ` · ${d.description}`}</span>
                          <span className={cn('shrink-0', status.urgent && 'text-destructive')}>{status.text}</span>
                        </div>
                      </SelectableRow>
                    </li>
                  )
                })}
              </ul>

              {paged.totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 border-t px-(--card-spacing) py-3 text-xs text-muted-foreground tabular-nums">
                  <span>{paged.from}–{paged.to} dari {paged.total}</span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Halaman sebelumnya"
                      disabled={paged.page <= 1}
                      onClick={() => setPage(p => Math.max(1, p - 1))}
                    >
                      <ChevronLeft />
                    </Button>
                    <span className="min-w-12 text-center font-medium text-foreground">
                      {paged.page} / {paged.totalPages}
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon-sm"
                      aria-label="Halaman berikutnya"
                      disabled={paged.page >= paged.totalPages}
                      onClick={() => setPage(p => Math.min(paged.totalPages, p + 1))}
                    >
                      <ChevronRight />
                    </Button>
                  </div>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>
      </>}

      <DetailDialog open={detailOpen && !!detail} onOpenChange={setDetailOpen} title={detail?.counterparty ?? ''}>
        {detail && (
          <DebtDetail
            debt={detail}
            today={today}
            onPay={() => { setDetailOpen(false); setPaying(detail) }}
            onCancel={() => { setDetailOpen(false); setCancelling(detail) }}
          />
        )}
      </DetailDialog>

      <DebtPaymentDialog
        debt={paying}
        onOpenChange={open => { if (!open) setPaying(null) }}
        onSubmit={submitPayment}
      />

      <AlertDialog open={Boolean(cancelling)} onOpenChange={open => { if (!cancelBusy && !open) setCancelling(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Batalkan catatan ini?</AlertDialogTitle>
            <AlertDialogDescription>
              {cancelling && (
                <>
                  {cancelling.debt_type === 'receivable' ? 'Piutang' : 'Utang'} {cancelling.counterparty} (<RupiahText amount={cancelling.principal_amount} />) tetap tersimpan di riwayat, tapi tidak dihitung lagi.
                </>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cancelBusy}>Tidak jadi</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmCancel} disabled={cancelBusy}>
              {cancelBusy ? 'Membatalkan…' : 'Ya, batalkan'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

export type { DebtInput }
