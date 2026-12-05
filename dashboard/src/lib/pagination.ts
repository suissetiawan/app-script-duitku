export interface PageSlice<T> {
  items: T[]
  page: number
  pageSize: number
  total: number
  totalPages: number
  from: number
  to: number
}

/** Slices `list` into a clamped 1-based page with display bounds (`from`..`to`). */
export function paginate<T>(list: readonly T[], page: number, pageSize = 10): PageSlice<T> {
  const safeSize = Math.max(1, Math.trunc(pageSize) || 10)
  const total = list.length
  const totalPages = Math.max(1, Math.ceil(total / safeSize))
  const safePage = Math.min(totalPages, Math.max(1, Math.trunc(page) || 1))
  if (total === 0) {
    return { items: [], page: 1, pageSize: safeSize, total: 0, totalPages: 1, from: 0, to: 0 }
  }
  const start = (safePage - 1) * safeSize
  const items = list.slice(start, start + safeSize)
  return {
    items,
    page: safePage,
    pageSize: safeSize,
    total,
    totalPages,
    from: start + 1,
    to: start + items.length
  }
}
