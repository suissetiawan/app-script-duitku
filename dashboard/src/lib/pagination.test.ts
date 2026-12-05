import { describe, expect, test } from 'vitest'
import { paginate } from './pagination'

describe('paginate', () => {
  const data = Array.from({ length: 23 }, (_, i) => i + 1)

  test('returns requested slice with 1-based display bounds', () => {
    expect(paginate(data, 1, 10)).toEqual({
      items: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      page: 1,
      pageSize: 10,
      total: 23,
      totalPages: 3,
      from: 1,
      to: 10
    })
    expect(paginate(data, 3, 10)).toEqual({
      items: [21, 22, 23],
      page: 3,
      pageSize: 10,
      total: 23,
      totalPages: 3,
      from: 21,
      to: 23
    })
  })

  test('clamps out-of-range page numbers and handles empty lists', () => {
    expect(paginate(data, 0, 10).page).toBe(1)
    expect(paginate(data, 99, 10).page).toBe(3)
    expect(paginate([], 2, 10)).toEqual({
      items: [],
      page: 1,
      pageSize: 10,
      total: 0,
      totalPages: 1,
      from: 0,
      to: 0
    })
  })
})
