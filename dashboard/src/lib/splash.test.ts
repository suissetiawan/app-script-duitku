import { describe, expect, it } from 'vitest'
import { SPLASH_MIN_MS, splashDelay } from './splash'

describe('splashDelay', () => {
  it('keeps a fast start on screen for the minimum time', () => {
    expect(splashDelay(0)).toBe(SPLASH_MIN_MS)
    expect(splashDelay(300)).toBe(SPLASH_MIN_MS - 300)
  })
  it('adds nothing to a slow start', () => {
    expect(splashDelay(SPLASH_MIN_MS)).toBe(0)
    expect(splashDelay(5000)).toBe(0)
  })
})
