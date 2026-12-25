import type { BudgetProgress, CategoryAmount } from './types'

export interface CategoryRow { id: string; name: string; spent: number; budget?: BudgetProgress }

/**
 * One row per category from its spending and its budget. Categories with only one of the two
 * are kept. Over budget first (they need attention), then the largest spending.
 */
export function mergeCategories(spending: CategoryAmount[] = [], budgets: BudgetProgress[] = []): CategoryRow[] {
  const rows = new Map<string, CategoryRow>()
  spending.forEach(c => rows.set(c.category_id, { id: c.category_id, name: c.category_name, spent: c.amount }))
  budgets.filter(b => b.planned_amount > 0).forEach(b => {
    const row = rows.get(b.category_id)
    if (row) row.budget = b
    else rows.set(b.category_id, { id: b.category_id, name: b.category_name, spent: b.actual_spending, budget: b })
  })
  const over = (r: CategoryRow) => (r.budget?.is_over_budget ? 1 : 0)
  return [...rows.values()].sort((a, b) => over(b) - over(a) || b.spent - a.spent || a.name.localeCompare(b.name))
}
