import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, MoreHorizontal, Pencil, Search, Undo2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { RupiahText } from '@/components/RupiahText'
import { shortDate } from '@/lib/format'
import { paginate } from '@/lib/pagination'
import { NumiMascot } from '@/components/brand'
import { cn } from '@/lib/utils'
import type { Transaction } from '@/lib/types'
import { ReverseDialog } from './ReverseDialog'

export type TypeFilter = 'all' | 'expense' | 'income' | 'transfer'

const TYPE_LABEL: Record<string, string> = { expense: 'Pengeluaran', income: 'Pemasukan', transfer: 'Transfer' }

function amountPrefix(t: Transaction) {
  if (t.type === 'income') return '+'
  if (t.type === 'expense') return '−'
  return ''
}

function amountTone(t: Transaction) {
  if (t.status === 'reversed') return 'text-muted-foreground line-through'
  return t.type === 'income' ? 'text-success' : ''
}

function accountText(t: Transaction) {
  return t.type === 'transfer' && t.to_account_name ? (
    <span className="inline-flex items-center gap-1">
      {t.account_name || '–'} <ArrowRight className="size-3" aria-label="ke" /> {t.to_account_name}
    </span>
  ) : (t.account_name || '–')
}

/** Plain-text variant so CSS truncation works inside one line on mobile. */
function accountPlain(t: Transaction) {
  return t.type === 'transfer' && t.to_account_name ? `${t.account_name || '–'} → ${t.to_account_name}` : (t.account_name || '–')
}

function RowMenu({ t, onEdit, onReverse }: { t: Transaction; onEdit?: (t: Transaction) => void; onReverse: (t: Transaction) => void }) {
  if (t.status === 'reversed') return <span className="sr-only">Sudah dibatalkan</span>
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`Aksi untuk ${t.description || 'transaksi'}`} />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {onEdit && (
          <DropdownMenuItem onClick={() => onEdit(t)}>
            <Pencil />
            Edit transaksi
          </DropdownMenuItem>
        )}
        <DropdownMenuItem variant="destructive" onClick={() => onReverse(t)}>
          <Undo2 />
          Batalkan transaksi
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Rows shared by Ringkasan and the Transaksi page: a list up to tablet width, a table from lg. */
function TransactionRows({ items, onEdit, onReverse }: {
  items: Transaction[]
  onEdit?: (t: Transaction) => void
  onReverse: (t: Transaction, reason: string) => Promise<void>
}) {
  const [target, setTarget] = useState<Transaction | null>(null)
  return (
    <>
      {/* Phones and tablets: list */}
      <ul className="divide-y border-t lg:hidden">
        {items.map(t => (
          <li key={t.transaction_id} className={cn('flex items-center gap-3 px-(--card-spacing) py-3', t.status === 'reversed' && 'opacity-60')}>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="truncate text-sm font-medium">{t.description || TYPE_LABEL[t.type]}</p>
              <p className="truncate text-xs text-muted-foreground">
                {shortDate(t.date)} · {t.type === 'transfer' ? accountPlain(t) : `${t.category_name || '–'} · ${accountPlain(t)}`}
              </p>
            </div>
            <div className="shrink-0 text-right">
              <p className={cn('text-sm font-medium tabular-nums', amountTone(t))}>
                <RupiahText amount={t.amount} prefix={amountPrefix(t)} />
              </p>
              {t.status === 'reversed' && <p className="text-xs text-muted-foreground">Dibatalkan</p>}
            </div>
            <RowMenu t={t} onEdit={onEdit} onReverse={setTarget} />
          </li>
        ))}
      </ul>

      {/* Desktop: table */}
      <div className="hidden lg:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-y text-left text-xs text-muted-foreground">
              <th scope="col" className="px-(--card-spacing) py-2 font-medium">Tanggal</th>
              <th scope="col" className="px-(--card-spacing) py-2 font-medium">Deskripsi</th>
              <th scope="col" className="px-(--card-spacing) py-2 font-medium">Kategori</th>
              <th scope="col" className="px-(--card-spacing) py-2 font-medium">Rekening</th>
              <th scope="col" className="px-(--card-spacing) py-2 text-right font-medium">Nominal</th>
              <th scope="col" className="w-12 px-(--card-spacing) py-2"><span className="sr-only">Aksi</span></th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {items.map(t => (
              <tr key={t.transaction_id} className={cn('hover:bg-muted/40', t.status === 'reversed' && 'opacity-60')}>
                <td className="px-(--card-spacing) py-3.5 whitespace-nowrap text-muted-foreground tabular-nums">{shortDate(t.date)}</td>
                <td className="max-w-64 px-(--card-spacing) py-3.5">
                  <div className="flex items-center gap-2">
                    <span className="truncate">{t.description || TYPE_LABEL[t.type]}</span>
                    {t.status === 'reversed' && <Badge variant="outline">Dibatalkan</Badge>}
                  </div>
                </td>
                <td className="px-(--card-spacing) py-3.5 text-muted-foreground">{t.type === 'transfer' ? 'Transfer' : (t.category_name || '–')}</td>
                <td className="px-(--card-spacing) py-3.5 text-muted-foreground">{accountText(t)}</td>
                <td className={cn('px-(--card-spacing) py-3.5 text-right whitespace-nowrap tabular-nums', amountTone(t))}>
                  <RupiahText amount={t.amount} prefix={amountPrefix(t)} />
                </td>
                <td className="px-(--card-spacing) py-2 text-right"><RowMenu t={t} onEdit={onEdit} onReverse={setTarget} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ReverseDialog
        transaction={target}
        onOpenChange={open => { if (!open) setTarget(null) }}
        onConfirm={async reason => {
          if (target) await onReverse(target, reason)
          setTarget(null)
        }}
      />
    </>
  )
}

function LoadingRows() {
  return (
    <div className="space-y-3 px-(--card-spacing)">
      {Array.from({ length: 5 }, (_, i) => <Skeleton key={i} className="h-10 w-full" />)}
    </div>
  )
}

const RECENT = 5

/** The latest transactions on Ringkasan. Search and filters live on the Transaksi page. */
export function RecentTransactionsCard({ items, loading, onViewAll, onEdit, onReverse }: {
  items?: Transaction[]
  loading: boolean
  onViewAll: () => void
  onEdit?: (t: Transaction) => void
  onReverse: (t: Transaction, reason: string) => Promise<void>
}) {
  const recent = (items ?? []).filter(t => t.status !== 'reversed').slice(0, RECENT)
  return (
    <Card className="pb-0">
      <CardHeader className="flex flex-row items-center justify-between gap-2">
        <CardTitle>Transaksi</CardTitle>
        <Button type="button" variant="ghost" onClick={onViewAll} className="-my-3 -mr-3 h-11 px-3 text-primary sm:h-11">
          Lihat semua
          <ChevronRight />
        </Button>
      </CardHeader>
      <CardContent className="px-0 pb-1">
        {loading ? <div className="pb-4"><LoadingRows /></div>
          : !recent.length ? <p className="pt-2 pb-8 text-center text-sm text-muted-foreground">Belum ada transaksi.</p>
            : <TransactionRows items={recent} onEdit={onEdit} onReverse={onReverse} />}
      </CardContent>
    </Card>
  )
}

const PAGE_SIZE = 10

interface Props {
  items?: Transaction[]
  loading: boolean
  periodKey?: string
  filter: TypeFilter
  onFilterChange: (f: TypeFilter) => void
  search: string
  onSearchChange: (q: string) => void
  /** Options for the category and account filters (shown when there is more than one). */
  categories?: FilterOption[]
  accounts?: FilterOption[]
  categoryId?: string | null
  accountId?: string | null
  onCategoryChange?: (opt: FilterOption | null) => void
  onAccountChange?: (opt: FilterOption | null) => void
  onEdit?: (t: Transaction) => void
  onReverse: (t: Transaction, reason: string) => Promise<void>
}

export interface FilterOption { id: string; name: string }

const ALL = '__all__'

/** Compact dropdown: the trigger reads "Kategori" until something is picked; "Semua …" clears it. */
function FilterSelect({ label, placeholder, allLabel, options, value, onChange }: {
  label: string
  placeholder: string
  allLabel: string
  options: FilterOption[]
  value?: string | null
  onChange: (opt: FilterOption | null) => void
}) {
  const items = [{ value: ALL, label: allLabel }, ...options.map(o => ({ value: o.id, label: o.name }))]
  const active = !!value && options.some(o => o.id === value)
  return (
    <Select
      items={items}
      value={active ? value : ALL}
      onValueChange={v => onChange(v === ALL ? null : options.find(o => o.id === v) ?? null)}
    >
      <SelectTrigger aria-label={label} className={cn('w-full min-w-0 sm:w-40', active && 'border-primary/40 bg-primary/10 text-primary')}>
        <SelectValue>{(v: string) => (v === ALL ? placeholder : items.find(i => i.value === v)?.label ?? placeholder)}</SelectValue>
      </SelectTrigger>
      <SelectContent className="max-h-64">
        {items.map(i => <SelectItem key={i.value} value={i.value}>{i.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

/** Transaksi page: search, filters and every row of the period. */
export function TransactionsCard({
  items, loading, periodKey, filter, onFilterChange, search, onSearchChange,
  categories = [], accounts = [], categoryId, accountId, onCategoryChange, onAccountChange,
  onEdit, onReverse
}: Props) {
  const [page, setPage] = useState(1)
  const showCategory = !!onCategoryChange
  const showAccount = !!onAccountChange

  useEffect(() => {
    setPage(1)
  }, [periodKey, filter, search, categoryId, accountId])

  const paged = paginate(items ?? [], page, PAGE_SIZE)

  return (
    <Card>
      <CardHeader className="gap-3">
        <div className="flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
          <div className="relative flex-1 sm:max-w-64">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={e => onSearchChange(e.target.value)}
              placeholder="Cari transaksi…"
              aria-label="Cari transaksi"
              className="pl-10 pr-9"
            />
            {search && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="Hapus pencarian"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            )}
          </div>
          {(showCategory || showAccount) && (
            <div className="grid grid-cols-2 gap-2.5 sm:flex">
              {showCategory && (
                <FilterSelect label="Filter kategori" placeholder="Kategori" allLabel="Semua kategori" options={categories} value={categoryId} onChange={onCategoryChange!} />
              )}
              {showAccount && (
                <FilterSelect label="Filter rekening" placeholder="Rekening" allLabel="Semua rekening" options={accounts} value={accountId} onChange={onAccountChange!} />
              )}
            </div>
          )}
          </div>
          <Tabs value={filter} onValueChange={v => onFilterChange(v as TypeFilter)}>
            <TabsList className="w-full sm:w-fit">
              <TabsTrigger value="all">Semua</TabsTrigger>
              <TabsTrigger value="expense">Keluar</TabsTrigger>
              <TabsTrigger value="income">Masuk</TabsTrigger>
              <TabsTrigger value="transfer">Transfer</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
      </CardHeader>
      <CardContent className="px-0">
        {loading ? (
          <LoadingRows />
        ) : !items?.length ? (
          <div className="flex flex-col items-center gap-2 py-8 text-sm text-muted-foreground">
            <NumiMascot mood="thinking" size={56} />
            Tidak ada transaksi.
            {(categoryId || accountId) && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => { onCategoryChange?.(null); onAccountChange?.(null) }}
              >
                Hapus filter
              </Button>
            )}
          </div>
        ) : (
          <>
            <TransactionRows items={paged.items} onEdit={onEdit} onReverse={onReverse} />
            {paged.totalPages > 1 && (
              <div className="flex items-center justify-between gap-2 border-t px-(--card-spacing) py-3 text-xs text-muted-foreground tabular-nums">
                <span>
                  {paged.from}–{paged.to} dari {paged.total}
                </span>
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
  )
}
