const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

/** Rupiah from an integer amount. Money is never treated as a float. */
export function formatRupiah(amount: number | string | undefined | null): string {
  const n = typeof amount === 'number' ? amount : parseInt(String(amount ?? 0), 10) || 0
  const sign = n < 0 ? '−' : ''
  return `${sign}Rp${idr.format(Math.abs(Math.trunc(n)))}`
}

/** "2026-11" for the given date (local time). */
export function toMonthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  return toMonthKey(new Date(y, m - 1 + delta, 1))
}

export function monthLabel(month: string, style: 'long' | 'short' = 'long'): string {
  const [y, m] = month.split('-').map(Number)
  return new Intl.DateTimeFormat('id-ID', { month: style, year: 'numeric' }).format(new Date(y, m - 1, 1))
}

export function monthName(monthIndex: number): string {
  return new Intl.DateTimeFormat('id-ID', { month: 'short' }).format(new Date(2026, monthIndex, 1))
}

/** "27 Nov" from "2026-11-27". */
export function shortDate(date: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(date || '')
  if (!match) return date || '–'
  const d = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]))
  return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(d)
}

export function percent(fraction: number): string {
  return `${Math.round((fraction || 0) * 100)}%`
}
