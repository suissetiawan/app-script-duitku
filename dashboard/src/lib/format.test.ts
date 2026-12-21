import { describe, expect, test } from 'vitest'
import {
  cappedPercent, digitsOnly, formatCompactRupiah, formatFriendlyGreeting, formatHeaderStatus, formatRupiah,
  greetingForHour, groupDigits, halfHourTimes, isCustomPayday, monthLabel, percent, periodForDate,
  periodRange, shiftMonth, shortDate, shortRange, toMonthKey
} from './format'
import { humanMessage } from './api'

describe('formatRupiah', () => {
  test('formats integer rupiah with id-ID grouping', () => {
    expect(formatRupiah(9300000)).toBe('Rp9.300.000')
    expect(formatRupiah(0)).toBe('Rp0')
  })
  test('negative amounts use a minus sign', () => {
    expect(formatRupiah(-20000)).toBe('−Rp20.000')
  })
  test('strings, null and undefined are handled', () => {
    expect(formatRupiah('45000')).toBe('Rp45.000')
    expect(formatRupiah(undefined)).toBe('Rp0')
    expect(formatRupiah(null)).toBe('Rp0')
  })
  test('never shows fractional rupiah', () => {
    expect(formatRupiah(1500.7)).toBe('Rp1.500')
  })
})

describe('formatCompactRupiah', () => {
  test('leaves values below compactFrom exact', () => {
    expect(formatCompactRupiah(0)).toBe('Rp0')
    expect(formatCompactRupiah(66_000)).toBe('Rp66.000')
    expect(formatCompactRupiah(99_999)).toBe('Rp99.999')
    expect(formatCompactRupiah(-50_000)).toBe('−Rp50.000')
    expect(formatCompactRupiah(500_000, 1_000_000)).toBe('Rp500.000')
  })
  test('compacts ratusan ribu as rb from Rp100.000', () => {
    expect(formatCompactRupiah(100_000)).toBe('Rp100 rb')
    expect(formatCompactRupiah(216_000)).toBe('Rp216 rb')
    expect(formatCompactRupiah(215_250)).toBe('Rp215 rb')
    expect(formatCompactRupiah(472_333)).toBe('Rp472 rb')
    expect(formatCompactRupiah(472_500)).toBe('Rp473 rb')
    expect(formatCompactRupiah(-120_000)).toBe('−Rp120 rb')
    expect(formatCompactRupiah(999_999)).toBe('Rp1 jt')
  })
  test('compacts jt, M, T, and rb with Indonesian units', () => {
    expect(formatCompactRupiah(5_000_000)).toBe('Rp5 jt')
    expect(formatCompactRupiah(1_250_000)).toBe('Rp1,25 jt')
    expect(formatCompactRupiah(23_018_455)).toBe('Rp23,02 jt')
    expect(formatCompactRupiah(253_203_000)).toBe('Rp253,2 jt')
    expect(formatCompactRupiah(-253_203_000)).toBe('−Rp253,2 jt')
    expect(formatCompactRupiah(1_500_000_000)).toBe('Rp1,5 M')
    expect(formatCompactRupiah(2_000_000_000_000)).toBe('Rp2 T')
    expect(formatCompactRupiah(250_000, 1_000)).toBe('Rp250 rb')
  })
  test('promotes to next unit when rounding hits 1000', () => {
    expect(formatCompactRupiah(999_990_000)).toBe('Rp1 M')
  })
})

describe('month helpers', () => {
  test('shiftMonth crosses year boundaries', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
  })
  test('toMonthKey pads the month', () => {
    expect(toMonthKey(new Date(2026, 2, 15))).toBe('2026-03')
  })
  test('labels are Indonesian', () => {
    expect(monthLabel('2026-11').toLowerCase()).toContain('november')
    expect(shortDate('2026-11-27')).toMatch(/27/)
    expect(shortDate('')).toBe('–')
  })
  test('percent rounds a fraction', () => {
    expect(percent(0.983)).toBe('98%')
  })
})

describe('humanMessage', () => {
  test('strips the server error code prefix', () => {
    expect(humanMessage(new Error('UNAUTHORIZED: Silakan login.'))).toBe('Silakan login.')
    expect(humanMessage(new Error('LOGIN_LOCKED: Terlalu banyak percobaan gagal.'))).toBe('Terlalu banyak percobaan gagal.')
  })
})

describe('input helpers', () => {
  test('digitsOnly strips separators and leading zeros', () => {
    expect(digitsOnly('Rp 1.500.000')).toBe('1500000')
    expect(digitsOnly('007')).toBe('7')
    expect(digitsOnly('')).toBe('')
  })
  test('groupDigits formats for display', () => {
    expect(groupDigits('1500000')).toBe('1.500.000')
    expect(groupDigits('')).toBe('')
  })
  test('halfHourTimes covers the whole day in 30-minute steps', () => {
    const t = halfHourTimes()
    expect(t).toHaveLength(48)
    expect(t[0]).toBe('00:00')
    expect(t[43]).toBe('21:30')
    expect(t[47]).toBe('23:30')
  })
})

describe('payday period helpers', () => {
  test('monthly mode and payday day=1 match calendar month', () => {
    expect(isCustomPayday({ mode: 'monthly', payday_day: 25 })).toBe(false)
    expect(isCustomPayday({ mode: 'payday', payday_day: 1 })).toBe(false)
    expect(periodRange('2026-02', { mode: 'monthly', payday_day: 25 })).toEqual({
      from: '2026-02-01', to: '2026-02-28', days: 28
    })
  })

  test('payday day=25 computes range and active period by ending month', () => {
    const cfg = { mode: 'payday' as const, payday_day: 25 }
    expect(isCustomPayday(cfg)).toBe(true)
    expect(periodRange('2026-12', cfg)).toEqual({ from: '2026-11-25', to: '2026-12-24', days: 30 })
    expect(periodRange('2026-01', cfg)).toEqual({ from: '2025-12-25', to: '2026-01-24', days: 31 })
    expect(periodForDate('2026-11-24', cfg)).toBe('2026-11')
    expect(periodForDate('2026-11-25', cfg)).toBe('2026-12')
    expect(periodForDate('2026-12-24', cfg)).toBe('2026-12')
    expect(periodForDate('2026-12-25', cfg)).toBe('2027-01')
    expect(shortRange('2026-11-25', '2026-12-24')).toContain('–')
  })

  test('payday day=31 clamps across February without gaps', () => {
    const cfg = { mode: 'payday' as const, payday_day: 31 }
    expect(periodRange('2026-02', cfg)).toEqual({ from: '2026-01-31', to: '2026-02-27', days: 28 })
    expect(periodRange('2026-03', cfg)).toEqual({ from: '2026-02-28', to: '2026-03-30', days: 31 })
    expect(periodForDate('2026-02-27', cfg)).toBe('2026-02')
    expect(periodForDate('2026-02-28', cfg)).toBe('2026-03')
  })
})

describe('header status & greeting helpers (Asia/Jakarta)', () => {
  test('greetingForHour covers morning, afternoon, evening, and night with friendly copy', () => {
    expect(greetingForHour(6).title).toContain('Selamat pagi')
    expect(greetingForHour(12).title).toContain('Selamat siang')
    expect(greetingForHour(16).title).toContain('Selamat sore')
    expect(greetingForHour(21).title).toContain('Selamat malam')
    expect(greetingForHour(2).title).toContain('Selamat malam')
  })
  test('formatHeaderStatus and formatFriendlyGreeting use Asia/Jakarta', () => {
    // 2026-12-05T14:08:00Z = 21:08 WIB on Sab, 5 Des 2026
    const sample = new Date('2026-12-05T14:08:00Z')
    const status = formatHeaderStatus(sample)
    const greeting = formatFriendlyGreeting(sample)
    expect(status.clock).toBe('21:08')
    expect(status.time).toBe('21:08 WIB')
    expect(status.date).toMatch(/5/)
    expect(greeting.title).toContain('Selamat malam')
  })
})

describe('cappedPercent', () => {
  test('shows normal and over-budget shares, capping absurd ones', () => {
    expect(cappedPercent(0)).toBe('0%')
    expect(cappedPercent(120)).toBe('120%')
    expect(cappedPercent(999)).toBe('999%')
    expect(cappedPercent(21600)).toBe('999%+')
  })
})
