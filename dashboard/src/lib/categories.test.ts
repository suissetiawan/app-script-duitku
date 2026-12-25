import { describe, expect, test } from 'vitest'
import { mergeCategories } from './categories'
import type { BudgetProgress } from './types'

const budget = (id: string, planned: number, actual: number): BudgetProgress => ({
  budget_id: `b_${id}`, category_id: id, category_name: id, planned_amount: planned, actual_spending: actual,
  remaining_amount: planned - actual, percentage_used: planned ? Math.round((actual / planned) * 100) : 0, is_over_budget: actual > planned
})

describe('mergeCategories', () => {
  test('joins spending with its budget and keeps categories that have only one of them', () => {
    const rows = mergeCategories(
      [{ category_id: 'makan', category_name: 'Makan', amount: 60000 }, { category_id: 'hobi', category_name: 'Hobi', amount: 90000 }],
      [budget('makan', 500000, 60000), budget('langganan', 200000, 0)]
    )
    expect(rows.map(r => [r.id, r.spent, r.budget?.remaining_amount])).toEqual([
      ['hobi', 90000, undefined], ['makan', 60000, 440000], ['langganan', 0, 200000]
    ])
  })

  test('over budget comes first even when it is the smallest; a zero budget counts as none', () => {
    const rows = mergeCategories(
      [{ category_id: 'a', category_name: 'A', amount: 900 }, { category_id: 'b', category_name: 'B', amount: 100 }],
      [budget('b', 50, 100), budget('a', 0, 900)]
    )
    expect(rows.map(r => r.id)).toEqual(['b', 'a'])
    expect(rows[1].budget).toBeUndefined()
  })

  test('nothing recorded gives no rows', () => {
    expect(mergeCategories(undefined, undefined)).toEqual([])
  })
})
