import { afterEach, describe, expect, test, vi } from 'vitest'
import { withRequestId } from './requestId'

const input = { amount: 45000, description: 'Makan siang' }
const ok = (ids: string[]) => async (b: { request_id: string }) => { ids.push(b.request_id); return 'ok' }
const timeout = (ids: string[]) => async (b: { request_id: string }) => { ids.push(b.request_id); throw new Error('timeout') }

afterEach(() => { vi.useRealTimers() })

describe('withRequestId', () => {
  test('a resend after a failure reuses the ID; a new entry after success gets its own', async () => {
    const ids: string[] = []
    await expect(withRequestId('a', input, timeout(ids))).rejects.toThrow('timeout')
    await withRequestId('a', { ...input }, ok(ids))
    await withRequestId('a', input, ok(ids))
    expect(ids[1]).toBe(ids[0])
    expect(ids[2]).not.toBe(ids[0])
    expect(ids[0]).toMatch(/^[A-Za-z0-9_-]{8,100}$/)
  })

  test('different content or a different action never shares an ID', async () => {
    const ids: string[] = []
    await expect(withRequestId('b', input, timeout(ids))).rejects.toThrow()
    await withRequestId('b', { ...input, amount: 1 }, ok(ids))
    await withRequestId('c', input, ok(ids))
    expect(new Set(ids).size).toBe(3)
  })

  test('the ID expires, so the same entry much later is a new one', async () => {
    vi.useFakeTimers()
    const ids: string[] = []
    await expect(withRequestId('d', input, timeout(ids))).rejects.toThrow()
    vi.advanceTimersByTime(11 * 60_000)
    await withRequestId('d', input, ok(ids))
    expect(ids[1]).not.toBe(ids[0])
  })
})
