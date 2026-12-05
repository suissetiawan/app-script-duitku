import { useEffect, useMemo, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { digitsOnly, groupDigits } from '@/lib/format'
import type { OverviewAccount, OverviewCategory, Transaction, TransactionInput, TxnType } from '@/lib/types'

interface Props {
  open: boolean
  transaction?: Transaction | null
  accounts: OverviewAccount[]
  categories: OverviewCategory[]
  onOpenChange: (open: boolean) => void
  onSubmit: (input: TransactionInput) => Promise<void>
}

function localTodayYmd() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function TransactionDialog({ open, transaction, accounts, categories, onOpenChange, onSubmit }: Props) {
  const editing = Boolean(transaction)
  const [type, setType] = useState<TxnType>('expense')
  const [amount, setAmount] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(localTodayYmd)
  const [categoryId, setCategoryId] = useState('')
  const [accountId, setAccountId] = useState('')
  const [toAccountId, setToAccountId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const filteredCategories = useMemo(
    () => categories.filter(c => c.category_type === type),
    [categories, type]
  )

  useEffect(() => {
    if (!open) return
    setError(null)
    if (transaction) {
      setType(transaction.type)
      setAmount(String(transaction.amount || ''))
      setDescription(transaction.description || '')
      setDate(transaction.date || localTodayYmd())
      setCategoryId(transaction.category_id || '')
      setAccountId(transaction.account_id || '')
      setToAccountId(transaction.to_account_id || '')
    } else {
      setType('expense')
      setAmount('')
      setDescription('')
      setDate(localTodayYmd())
      const firstExp = categories.find(c => c.category_type === 'expense')
      setCategoryId(firstExp?.category_id || '')
      setAccountId(accounts[0]?.account_id || '')
      setToAccountId(accounts[1]?.account_id || '')
    }
  }, [open, transaction, accounts, categories])

  function handleTypeChange(next: TxnType) {
    setType(next)
    setError(null)
    if (next === 'transfer') {
      setCategoryId('')
      if (!toAccountId || toAccountId === accountId) {
        const alt = accounts.find(a => a.account_id !== accountId)
        setToAccountId(alt?.account_id || '')
      }
    } else {
      const valid = categories.some(c => c.category_id === categoryId && c.category_type === next)
      if (!valid) {
        setCategoryId(categories.find(c => c.category_type === next)?.category_id || '')
      }
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const num = parseInt(amount || '0', 10)
    if (!Number.isInteger(num) || num <= 0) {
      setError('Nominal harus lebih dari Rp0.')
      return
    }
    if (!description.trim()) {
      setError('Deskripsi wajib diisi.')
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setError('Tanggal tidak valid.')
      return
    }
    if (!accountId) {
      setError('Rekening wajib dipilih.')
      return
    }
    if (type === 'transfer') {
      if (!toAccountId) {
        setError('Rekening tujuan wajib dipilih.')
        return
      }
      if (accountId === toAccountId) {
        setError('Rekening asal dan tujuan harus berbeda.')
        return
      }
    } else if (!categoryId) {
      setError('Kategori wajib dipilih.')
      return
    }

    setBusy(true)
    setError(null)
    try {
      await onSubmit({
        ...(transaction ? { transaction_id: transaction.transaction_id } : {}),
        type,
        date,
        amount: num,
        description: description.trim(),
        category_id: type === 'transfer' ? '' : categoryId,
        account_id: accountId,
        to_account_id: type === 'transfer' ? toAccountId : ''
      })
      onOpenChange(false)
    } catch (err) {
      setError(err instanceof Error ? err.message.replace(/^[A-Z_]+:\s*/, '') : 'Gagal menyimpan transaksi.')
    } finally {
      setBusy(false)
    }
  }

  const accountItems = accounts.map(a => ({ value: a.account_id, label: a.account_name }))
  const categoryItems = filteredCategories.map(c => ({ value: c.category_id, label: c.category_name }))

  return (
    <Dialog open={open} onOpenChange={next => { if (!busy) onOpenChange(next) }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{editing ? 'Edit transaksi' : 'Catat transaksi'}</DialogTitle>
        </DialogHeader>

        <form onSubmit={save} className="grid gap-4">
          <Tabs value={type} onValueChange={v => handleTypeChange(v as TxnType)}>
            <TabsList className="w-full">
              <TabsTrigger value="expense">Keluar</TabsTrigger>
              <TabsTrigger value="income">Masuk</TabsTrigger>
              <TabsTrigger value="transfer">Transfer</TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="grid gap-1.5">
            <Label htmlFor="txn-amount">Nominal</Label>
            <div className="relative">
              <span className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-muted-foreground">Rp</span>
              <Input
                id="txn-amount"
                inputMode="numeric"
                className="pl-9 text-right font-medium tabular-nums"
                placeholder="0"
                value={groupDigits(amount)}
                onChange={e => { setError(null); setAmount(digitsOnly(e.target.value)) }}
                autoFocus={!editing}
              />
            </div>
          </div>

          <div className="grid gap-1.5">
            <Label htmlFor="txn-desc">Deskripsi</Label>
            <Input
              id="txn-desc"
              placeholder="Makan siang"
              value={description}
              onChange={e => { setError(null); setDescription(e.target.value) }}
              maxLength={120}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="txn-date">Tanggal</Label>
              <Input
                id="txn-date"
                type="date"
                value={date}
                onChange={e => { setError(null); setDate(e.target.value) }}
              />
            </div>

            {type !== 'transfer' ? (
              <div className="grid gap-1.5">
                <Label htmlFor="txn-category">Kategori</Label>
                <Select items={categoryItems} value={categoryId} onValueChange={v => { setError(null); setCategoryId(String(v)) }}>
                  <SelectTrigger id="txn-category" className="w-full"><SelectValue placeholder="Pilih kategori" /></SelectTrigger>
                  <SelectContent className="max-h-64">
                    {categoryItems.map(c => <SelectItem key={c.value} value={c.value}>{c.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            ) : (
              <div className="grid gap-1.5">
                <Label htmlFor="txn-from">Dari rekening</Label>
                <Select items={accountItems} value={accountId} onValueChange={v => { setError(null); setAccountId(String(v)) }}>
                  <SelectTrigger id="txn-from" className="w-full"><SelectValue placeholder="Pilih rekening" /></SelectTrigger>
                  <SelectContent className="max-h-64">
                    {accountItems.map(a => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          {type !== 'transfer' ? (
            <div className="grid gap-1.5">
              <Label htmlFor="txn-account">Rekening</Label>
              <Select items={accountItems} value={accountId} onValueChange={v => { setError(null); setAccountId(String(v)) }}>
                <SelectTrigger id="txn-account" className="w-full"><SelectValue placeholder="Pilih rekening" /></SelectTrigger>
                <SelectContent className="max-h-64">
                  {accountItems.map(a => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          ) : (
            <div className="grid gap-1.5">
              <Label htmlFor="txn-to">Ke rekening</Label>
              <Select items={accountItems} value={toAccountId} onValueChange={v => { setError(null); setToAccountId(String(v)) }}>
                <SelectTrigger id="txn-to" className="w-full"><SelectValue placeholder="Pilih tujuan" /></SelectTrigger>
                <SelectContent className="max-h-64">
                  {accountItems.map(a => <SelectItem key={a.value} value={a.value}>{a.label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={busy}>
              Batal
            </Button>
            <Button type="submit" disabled={busy}>
              {busy ? 'Menyimpan…' : 'Simpan'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
