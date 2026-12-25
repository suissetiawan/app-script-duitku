import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, MoreHorizontal, Plus, Search, Undo2, X } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RupiahText } from '@/components/RupiahText'
import { NumiMascot } from '@/components/brand'
import { SectionHeader } from '@/components/settings/shared'
import { api } from '@/lib/api'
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

export function DebtsPage({ token, refreshRef, onAdd, onError }: Props) {
  const [filter, setFilter] = useState<DebtFilter>('open')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [paying, setPaying] = useState<DebtRecord | null>(null)
  const [cancelling, setCancelling] = useState<DebtRecord | null>(null)
  const [cancelBusy, setCancelBusy] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})

  const { data, loading, updating, reload } = usePageData<DebtsView>({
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
      const isOpen = d.status === 'open' || d.status === 'partial'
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

  const net = sum?.net_position ?? 0

  return (
    <div aria-busy={updating} className={cn('space-y-4 transition-opacity sm:space-y-6', updating && 'opacity-60')}>
      <SectionHeader
        title="Utang & Piutang"
        description="Buku terpisah dari Pemasukan dan Pengeluaran bulanan supaya arus kas dan anggaran tetap akurat."
        action={(
          <Button size="sm" onClick={onAdd} className="hidden sm:inline-flex">
            <Plus />
            Catat
          </Button>
        )}
      />

      {/* Summary KPIs */}
      <section aria-label="Ringkasan utang piutang" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Card size="sm">
          <CardContent className="space-y-1">
            <p className="text-[13px] text-muted-foreground sm:text-xs">Piutang aktif</p>
            {loading && !data ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <p className={cn('text-xl font-semibold tabular-nums tracking-tight', (sum?.total_receivable_open ?? 0) > 0 && 'text-success')}>
                <RupiahText amount={sum?.total_receivable_open ?? 0} />
              </p>
            )}
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="space-y-1">
            <p className="text-[13px] text-muted-foreground sm:text-xs">Utang aktif</p>
            {loading && !data ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <p className={cn('text-xl font-semibold tabular-nums tracking-tight', (sum?.total_payable_open ?? 0) > 0 && 'text-destructive')}>
                <RupiahText amount={sum?.total_payable_open ?? 0} />
              </p>
            )}
          </CardContent>
        </Card>

        <Card size="sm" className="col-span-2 lg:col-span-1">
          <CardContent className="space-y-1">
            <p className="text-[13px] text-muted-foreground sm:text-xs">Posisi bersih</p>
            {loading && !data ? (
              <Skeleton className="h-6 w-24" />
            ) : (
              <p className={cn(
                'text-xl font-semibold tabular-nums tracking-tight',
                net > 0 ? 'text-success' : net < 0 ? 'text-destructive' : ''
              )}>
                <RupiahText amount={net} />
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      <Card>
        <CardHeader className="gap-3">
          <CardTitle className="text-base sm:text-sm">Daftar catatan</CardTitle>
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
            <div className="space-y-3 px-4">
              {Array.from({ length: 4 }, (_, i) => <Skeleton key={i} className="h-14 w-full" />)}
            </div>
          ) : paged.total === 0 ? (
            <div className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground">
              <NumiMascot mood="happy" size={56} />
              {filter === 'history' ? 'Belum ada riwayat lunas.' : 'Belum ada catatan utang atau piutang.'}
            </div>
          ) : (
            <>
              <ul className="divide-y">
                {paged.items.map(d => {
                  const isOpen = d.status === 'open' || d.status === 'partial'
                  const overdue = isOpen && Boolean(d.due_date) && d.due_date! < today
                  const pct = d.principal_amount > 0 ? Math.round((d.paid_amount / d.principal_amount) * 100) : 0
                  const showPayments = Boolean(expanded[d.debt_id])

                  return (
                    <li key={d.debt_id} className={cn('space-y-2.5 px-4 py-3.5', d.status === 'cancelled' && 'opacity-60')}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[15px] font-medium sm:text-sm">{d.counterparty}</span>
                            <Badge variant="outline" className={d.debt_type === 'receivable' ? 'border-success/40 text-success' : 'border-border text-muted-foreground'}>
                              {d.debt_type === 'receivable' ? 'Piutang' : 'Utang'}
                            </Badge>
                            {overdue && <Badge variant="outline" className="border-destructive/40 text-destructive">Lewat tempo</Badge>}
                            {d.status === 'settled' && <Badge variant="outline" className="border-success/40 text-success">Lunas</Badge>}
                            {d.status === 'cancelled' && <Badge variant="outline">Dibatalkan</Badge>}
                          </div>
                          <p className="truncate text-[13px] text-muted-foreground sm:text-xs">
                            {d.description}
                            {d.due_date ? ` · tempo ${shortDate(d.due_date)}` : ''}
                          </p>
                        </div>

                        <div className="shrink-0 text-right">
                          <p className={cn(
                            'text-[15px] font-semibold tabular-nums sm:text-sm',
                            isOpen && (d.debt_type === 'receivable' ? 'text-success' : 'text-destructive')
                          )}>
                            <RupiahText amount={isOpen ? d.remaining_amount : d.principal_amount} />
                          </p>
                          {d.paid_amount > 0 && isOpen && (
                            <p className="text-xs text-muted-foreground tabular-nums">
                              dari <RupiahText amount={d.principal_amount} />
                            </p>
                          )}
                        </div>
                      </div>

                      {d.paid_amount > 0 && (
                        <Progress
                          value={Math.min(100, pct)}
                          aria-label={`Terbayar ${pct}%`}
                          className={cn(d.status === 'settled' && '[&_[data-slot=progress-indicator]]:bg-success')}
                        />
                      )}

                      {(isOpen || d.payments.length > 0) && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                          <div>
                            {d.payments.length > 0 && (
                              <button
                                type="button"
                                onClick={() => setExpanded(prev => ({ ...prev, [d.debt_id]: !prev[d.debt_id] }))}
                                className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                              >
                                {showPayments ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                                {d.payments.length} pembayaran
                              </button>
                            )}
                          </div>

                          {isOpen && (
                            <div className="flex items-center gap-1.5">
                              <Button type="button" size="sm" variant="outline" onClick={() => setPaying(d)}>
                                {d.paid_amount > 0 ? 'Bayar' : 'Lunasi'}
                              </Button>
                              <DropdownMenu>
                                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Aksi untuk ${d.counterparty}`} />}>
                                  <MoreHorizontal />
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-40">
                                  <DropdownMenuItem variant="destructive" onClick={() => setCancelling(d)}>
                                    <Undo2 />
                                    Batalkan
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          )}
                        </div>
                      )}

                      {showPayments && d.payments.length > 0 && (
                        <ul className="space-y-1.5 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                          {d.payments.map(p => (
                            <li key={p.payment_id} className="flex items-center justify-between gap-2">
                              <span className="truncate text-muted-foreground">
                                {shortDate(p.date)}{p.notes ? ` · ${p.notes}` : ''}
                              </span>
                              <span className="shrink-0 font-medium tabular-nums">
                                <RupiahText amount={p.amount} />
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  )
                })}
              </ul>

              {paged.totalPages > 1 && (
                <div className="flex items-center justify-between gap-2 border-t px-4 py-3 text-xs text-muted-foreground tabular-nums">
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
                  {cancelling.debt_type === 'receivable' ? 'Piutang' : 'Utang'} {cancelling.counterparty} (<RupiahText amount={cancelling.principal_amount} />) akan ditandai batal dan tetap tersimpan di riwayat audit.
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
