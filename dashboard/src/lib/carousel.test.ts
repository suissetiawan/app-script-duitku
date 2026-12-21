import { describe, expect, test } from 'vitest'
import { activeSlide } from './carousel'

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
