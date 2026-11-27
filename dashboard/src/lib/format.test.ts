import { describe, expect, test } from 'vitest'
import { formatRupiah, monthLabel, percent, shiftMonth, shortDate, toMonthKey } from './format'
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
