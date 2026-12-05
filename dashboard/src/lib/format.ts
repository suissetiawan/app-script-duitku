import type { PeriodConfig } from './types'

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

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m, 0)).getUTCDate()
}

export function shiftDateYmd(ymd: string, delta: number): string {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10)
}

export function isCustomPayday(period?: Partial<PeriodConfig>): boolean {
  return period?.mode === 'payday' && Number(period.payday_day) > 1
}

export function periodRange(month: string, period?: Partial<PeriodConfig>): { from: string; to: string; days: number } {
  const day = Number(period?.payday_day) || 1
  if (period?.mode !== 'payday' || day <= 1) {
    const days = daysInMonth(month)
    return { from: `${month}-01`, to: `${month}-${String(days).padStart(2, '0')}`, days }
  }
  const prevMonth = shiftMonth(month, -1)
  const startDay = Math.min(day, daysInMonth(prevMonth))
  const from = `${prevMonth}-${String(startDay).padStart(2, '0')}`
  const nextStartDay = Math.min(day, daysInMonth(month))
  const to = shiftDateYmd(`${month}-${String(nextStartDay).padStart(2, '0')}`, -1)
  const [fy, fm, fd] = from.split('-').map(Number)
  const [ty, tm, td] = to.split('-').map(Number)
  const days = Math.floor((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000) + 1
  return { from, to, days }
}

export function periodForDate(dateOrYmd: Date | string, period?: Partial<PeriodConfig>): string {
  const ymd = typeof dateOrYmd === 'string'
    ? dateOrYmd.slice(0, 10)
    : `${dateOrYmd.getFullYear()}-${String(dateOrYmd.getMonth() + 1).padStart(2, '0')}-${String(dateOrYmd.getDate()).padStart(2, '0')}`
  const calMonth = ymd.slice(0, 7)
  if (!isCustomPayday(period)) return calMonth
  const nextPeriod = shiftMonth(calMonth, 1)
  const nextStart = periodRange(nextPeriod, period).from
  return ymd >= nextStart ? nextPeriod : calMonth
}

/** "25 Nov–24 Des" */
export function shortRange(from: string, to: string): string {
  return `${shortDate(from)}–${shortDate(to)}`
}

/** Keeps digits only, without leading zeros, for rupiah inputs. */
export function digitsOnly(v: string): string {
  return v.replace(/\D/g, '').replace(/^0+(?=\d)/, '')
}

/** "1500000" → "1.500.000" for display inside an input. */
export function groupDigits(v: string): string {
  return v ? new Intl.NumberFormat('id-ID').format(Number(v)) : ''
}

/** "00:00", "00:30", … "23:30" */
export function halfHourTimes(): string[] {
  return Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`)
}

export function percent(fraction: number): string {
  return `${Math.round((fraction || 0) * 100)}%`
}
