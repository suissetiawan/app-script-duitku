import { expect, test } from 'vitest'
import { reportCategories } from './reportCategories'
import type { Report } from './types'

const day = (categories: object[]) => ({ kind: 'day', categories }) as unknown as Report
const month = (categories: object[], budgets: object[]) => ({ kind: 'month', categories, budgets }) as unknown as Report
const cat = (id: string, amount: number, extra = {}) => ({ category_id: id, category_name: id, amount, ...extra })

test('a day uses the daily limit and puts what is over it first', () => {
  const rows = reportCategories(day([
    cat('Transport', 45000, { daily_limit: 0, is_over_limit: false }),
    cat('Makan', 30000, { daily_limit: 20000, is_over_limit: true }),
    cat('Kopi', 0, { daily_limit: 30000, is_over_limit: false }),
    cat('Buku', 0, { daily_limit: 0, is_over_limit: false })
  ]))
  expect(rows.map(r => r.id)).toEqual(['Makan', 'Transport', 'Kopi'])
  expect(rows[0]).toMatchObject({ usedPct: 150, over: true, sharePct: null })
})

test('a month joins spending with its budget and keeps a budget without spending', () => {
  const rows = reportCategories(month(
    [cat('Makan', 90000, { share_pct: 90, change_pct: -5 }), cat('Buku', 10000, { share_pct: 10, change_pct: null })],
    [
      { category_id: 'Makan', category_name: 'Makan', planned: 100000, actual: 90000, remaining: 10000, used_pct: 90, is_over: false },
      { category_id: 'Kopi', category_name: 'Kopi', planned: 50000, actual: 0, remaining: 50000, used_pct: 0, is_over: false },
      { category_id: 'Kos', category_name: 'Kos', planned: 0, actual: 0, remaining: 0, used_pct: 0, is_over: false }
    ]
  ))
  expect(rows.map(r => [r.id, r.amount, r.limit])).toEqual([['Makan', 90000, 100000], ['Buku', 10000, 0], ['Kopi', 0, 50000]])
  expect(rows[0]).toMatchObject({ usedPct: 90, sharePct: 90, changePct: -5 })
  expect(rows[1].changePct).toBeNull()
})

test('a week has shares only', () => {
  const rows = reportCategories({ kind: 'period', categories: [cat('Makan', 5000, { share_pct: 100 })] } as unknown as Report)
  expect(rows).toEqual([{ id: 'Makan', name: 'Makan', amount: 5000, limit: 0, usedPct: 0, over: false, sharePct: 100, changePct: null }])
})
