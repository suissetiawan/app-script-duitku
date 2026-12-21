import type { PeriodConfig } from './types'

const idr = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

/** Rupiah from an integer amount. Money is never treated as a float. */
export function formatRupiah(amount: number | string | undefined | null): string {
  const n = typeof amount === 'number' ? amount : parseInt(String(amount ?? 0), 10) || 0
  const sign = n < 0 ? '−' : ''
  return `${sign}Rp${idr.format(Math.abs(Math.trunc(n)))}`
}

const COMPACT_UNITS = [
  { divisor: 1_000_000_000_000, suffix: 'T' },
  { divisor: 1_000_000_000, suffix: 'M' },
  { divisor: 1_000_000, suffix: 'jt' },
  { divisor: 1_000, suffix: 'rb' }
] as const

/** Amounts from Rp100.000 up read compact (`Rp216 rb`, `Rp9,3 jt`); smaller ones stay exact. */
export const COMPACT_FROM = 100_000

/**
 * Compact display for large integer rupiah (`Rp216 rb`, `Rp253,2 jt`, `Rp1,5 M`, `Rp2 T`),
 * leaving amounts below `compactFrom` exact. Display-only; pair with full `formatRupiah` detail on hover/tap.
 */
export function formatCompactRupiah(
  amount: number | string | undefined | null,
  compactFrom = COMPACT_FROM
): string {
  const raw = typeof amount === 'number' ? Math.trunc(amount) : parseInt(String(amount ?? 0), 10) || 0
  const abs = Math.abs(raw)
  if (abs < compactFrom) return formatRupiah(raw)

  const sign = raw < 0 ? '−' : ''
  for (let i = 0; i < COMPACT_UNITS.length; i++) {
    const { divisor, suffix } = COMPACT_UNITS[i]
    if (abs < divisor) continue
    // `rb` reads whole (Rp472 rb); larger units keep up to 2 decimals (Rp1,25 jt).
    const scale = suffix === 'rb' ? 1 : abs >= divisor * 100 ? 10 : 100
    const scaled = Math.round((abs * scale) / divisor)
    if (scaled >= 1000 * scale && i > 0) {
      return `${sign}Rp1 ${COMPACT_UNITS[i - 1].suffix}`
    }
    const whole = Math.floor(scaled / scale)
    const frac = scaled % scale
    if (frac === 0) return `${sign}Rp${idr.format(whole)} ${suffix}`
    const fracStr = String(frac).padStart(scale === 100 ? 2 : 1, '0').replace(/0+$/, '')
    return `${sign}Rp${idr.format(whole)},${fracStr} ${suffix}`
  }
  return formatRupiah(raw)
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

function jakartaHour(now: Date): number {
  return Number(
    new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jakarta', hour: 'numeric', hour12: false }).format(now)
  ) % 24
}

export function greetingForHour(hour: number): { title: string; message: string } {
  if (hour >= 4 && hour <= 10) {
    return { title: 'Selamat pagi 👋', message: 'Yuk mulai hari ini dengan catatan yang rapi ✨' }
  }
  if (hour >= 11 && hour <= 14) {
    return { title: 'Selamat siang 👋', message: 'Sempatin catat transaksi siangmu ya ✨' }
  }
  if (hour >= 15 && hour <= 17) {
    return { title: 'Selamat sore 👋', message: 'Biar Numi bantu jagain catatan keuanganmu hari ini ✨' }
  }
  return { title: 'Selamat malam 👋', message: 'Saatnya rehat, yuk intip ringkasanmu hari ini ✨' }
}

export function formatFriendlyGreeting(now: Date = new Date()): { title: string; message: string } {
  return greetingForHour(jakartaHour(now))
}

/**
 * Short Indonesian date and 24h time in explicit `Asia/Jakarta` timezone
 * (matching Numi backend timezone). Example: `date: "Sab, 5 Des"`, `clock: "21:08"`, `time: "21:08 WIB"`.
 */
export function formatHeaderStatus(now: Date = new Date()): {
  date: string
  clock: string
  time: string
} {
  const date = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
    day: 'numeric',
    month: 'short'
  }).format(now)
  const clock = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23'
  }).format(now).replace('.', ':')
  return {
    date,
    clock,
    time: `${clock} WIB`
  }
}

/** "120%" for a budget share; absurd values (a Rp1.000 budget) read "999%+". */
export function cappedPercent(pct: number): string {
  return pct > 999 ? '999%+' : `${pct}%`
}
