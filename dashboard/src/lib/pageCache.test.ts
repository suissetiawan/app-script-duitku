import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { FRESH_MS, pageCache } from './pageCache'

const later = <T,>() => {
  let resolve!: (v: T) => void
  const promise = new Promise<T>(r => { resolve = r })
  return { promise, resolve }
}

beforeEach(() => { vi.useFakeTimers() })
afterEach(() => {
  pageCache.clear('overview', 'report', 'review', 'debts', 'settings')
  vi.useRealTimers()
})

describe('pageCache', () => {
  test('a fresh copy needs no request; an old one is refreshed but stays visible meanwhile', async () => {
    const fetcher = vi.fn(async () => ({ total: 1 }))
    await pageCache.load('overview:current', fetcher)
    await pageCache.load('overview:current', fetcher)
    expect(fetcher).toHaveBeenCalledTimes(1)
    vi.advanceTimersByTime(FRESH_MS)
    const loading = pageCache.load('overview:current', fetcher)
    expect(pageCache.peek('overview:current')).toEqual({ total: 1 })
    await loading
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  test('the same request at the same time is sent once', async () => {
    const fetcher = vi.fn(async () => 1)
    await Promise.all([pageCache.load('debts:all', fetcher), pageCache.load('debts:all', fetcher)])
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  test('a save outdates its own pages only', async () => {
    await pageCache.load('overview:current', async () => 1)
    await pageCache.load('debts:all', async () => 1)
    pageCache.markOutdated('debts')
    expect(pageCache.isFresh('overview:current')).toBe(true)
    expect(pageCache.isOutdated('debts:all')).toBe(true)
    await pageCache.load('debts:all', async () => 2)
    expect(pageCache.peek('debts:all')).toBe(2)
    expect(pageCache.isOutdated('debts:all')).toBe(false)
  })

  test('an answer requested before a save is not trusted, and never replaces a newer one', async () => {
    const slow = later<string>()
    const first = pageCache.load('overview:current', () => slow.promise)
    pageCache.markOutdated('overview')
    await pageCache.load('overview:current', async () => 'after save')
    slow.resolve('before save')
    await first
    expect(pageCache.peek('overview:current')).toBe('after save')
  })

  test('after clear (logout, new period) a late answer is dropped', async () => {
    const slow = later<string>()
    const first = pageCache.load('overview:current', () => slow.promise)
    pageCache.clear('overview')
    slow.resolve('private')
    await first
    expect(pageCache.peek('overview:current')).toBeUndefined()
  })

  test('unchanged parts keep their identity, so forms being edited are not reset', async () => {
    await pageCache.load('settings:all', async () => ({ period: { mode: 'monthly' }, accounts: [1] }))
    const before = pageCache.peek<{ period: object }>('settings:all')!
    await pageCache.load('settings:all', async () => ({ period: { mode: 'monthly' }, accounts: [1, 2] }), true)
    const after = pageCache.peek<{ period: object; accounts: number[] }>('settings:all')!
    expect(after.period).toBe(before.period)
    expect(after.accounts).toEqual([1, 2])
  })

  test('a failed request keeps the old copy and can be retried', async () => {
    await pageCache.load('debts:all', async () => 1)
    await expect(pageCache.load('debts:all', async () => { throw new Error('timeout') }, true)).rejects.toThrow('timeout')
    expect(pageCache.peek('debts:all')).toBe(1)
    await pageCache.load('debts:all', async () => 2, true)
    expect(pageCache.peek('debts:all')).toBe(2)
  })
})
