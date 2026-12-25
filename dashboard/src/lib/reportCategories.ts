import type { Report } from './types'

export interface ReportCategoryRow {
  id: string
  name: string
  amount: number
  /** Daily limit (one day) or budget (a month); 0 when there is none. */
  limit: number
  usedPct: number
  over: boolean
  /** Share of total spending; null for one-day reports, which do not carry it. */
  sharePct: number | null
  changePct: number | null
}

/**
 * One row per category of a report, with the limit that applies to it. A budget without
 * spending is kept. Over the limit first, then the largest, like the Kategori card.
 */
export function reportCategories(report: Report): ReportCategoryRow[] {
  let rows: ReportCategoryRow[]
  if (report.kind === 'day') {
    rows = report.categories.map(c => ({
      id: c.category_id, name: c.category_name, amount: c.amount, limit: c.daily_limit,
      usedPct: c.daily_limit > 0 ? Math.round((c.amount * 100) / c.daily_limit) : 0,
      over: c.is_over_limit, sharePct: null, changePct: null
    }))
  } else {
    const budgets = new Map((report.kind === 'month' ? report.budgets : []).filter(b => b.planned > 0).map(b => [b.category_id, b]))
    rows = report.categories.map(c => {
      const b = budgets.get(c.category_id)
      budgets.delete(c.category_id)
      return {
        id: c.category_id, name: c.category_name, amount: c.amount, limit: b?.planned ?? 0,
        usedPct: b?.used_pct ?? 0, over: b?.is_over ?? false, sharePct: c.share_pct,
        changePct: 'change_pct' in c && typeof c.change_pct === 'number' ? c.change_pct : null
      }
    })
    budgets.forEach(b => rows.push({
      id: b.category_id, name: b.category_name, amount: b.actual, limit: b.planned,
      usedPct: b.used_pct, over: b.is_over, sharePct: 0, changePct: null
    }))
  }
  return rows
    .filter(r => r.amount > 0 || r.limit > 0)
    .sort((a, b) => Number(b.over) - Number(a.over) || b.amount - a.amount || a.name.localeCompare(b.name))
}
