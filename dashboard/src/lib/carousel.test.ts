import { describe, expect, test } from 'vitest'
import { activeSlide, desktopLayout } from './carousel'

const base = { slideWidth: 300, gap: 12, count: 3, atEnd: false }

describe('activeSlide', () => {
  test('follows the scroll position, switching at the halfway point', () => {
    expect(activeSlide({ ...base, scrollLeft: 0 })).toBe(0)
    expect(activeSlide({ ...base, scrollLeft: 150 })).toBe(0)
    expect(activeSlide({ ...base, scrollLeft: 170 })).toBe(1)
    expect(activeSlide({ ...base, scrollLeft: 312 })).toBe(1)
  })

  test('the end of the track is always the last slide', () => {
    expect(activeSlide({ ...base, scrollLeft: 200, atEnd: true })).toBe(2)
  })

  test('never goes out of range and survives empty or unmeasured carousels', () => {
    expect(activeSlide({ ...base, scrollLeft: -40 })).toBe(0)
    expect(activeSlide({ ...base, scrollLeft: 99999 })).toBe(2)
    expect(activeSlide({ ...base, count: 0, scrollLeft: 100 })).toBe(0)
    expect(activeSlide({ ...base, slideWidth: 0, scrollLeft: 100 })).toBe(0)
  })
})

describe('desktopLayout', () => {
  test('up to four cards share one row', () => {
    expect(desktopLayout(3)).toEqual({ grid: 'lg:grid-cols-3', spans: ['', '', ''] })
    expect(desktopLayout(4).grid).toBe('lg:grid-cols-4')
  })

  test('five cards wrap 3 + 2 and the last row fills the width', () => {
    const l = desktopLayout(5)
    expect(l.grid).toBe('lg:grid-cols-6')
    expect(l.spans).toEqual(['lg:col-span-2', 'lg:col-span-2', 'lg:col-span-2', 'lg:col-span-3', 'lg:col-span-3'])
  })

  test('six cards are two full rows; seven leave one card spanning the last row', () => {
    expect(desktopLayout(6).spans.every(s => s === 'lg:col-span-2')).toBe(true)
    expect(desktopLayout(7).spans[6]).toBe('lg:col-span-6')
  })

  test('survives an empty carousel', () => {
    expect(desktopLayout(0)).toEqual({ grid: 'lg:grid-cols-1', spans: [] })
  })
})
