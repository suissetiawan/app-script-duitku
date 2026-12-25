/**
 * What the server last returned for each page, kept in memory only (never localStorage:
 * this is financial data). Pages show it at once and ask the server again when it is old
 * or when a save in this tab made it outdated.
 *
 * Keys are `group:rest`; the group is what a save marks as outdated.
 */
export type PageGroup = 'overview' | 'report' | 'review' | 'debts' | 'settings'
export type PageKey = `${PageGroup}:${string}`

/** Changes made elsewhere (Slack, Sheets) show up after at most this long, or on pull to refresh. */
export const FRESH_MS = 60_000

interface Entry { data: unknown; seq: number; at: number }

const entries = new Map<PageKey, Entry>()
const inflight = new Map<PageKey, { seq: number; promise: Promise<unknown> }>()
const outdatedAt = new Map<string, number>()
const clearedAt = new Map<string, number>()
const listeners = new Set<() => void>()
/** Orders requests, saves and clears, so a slow old response never replaces a newer one. */
let seq = 0

const groupOf = (key: PageKey) => key.slice(0, key.indexOf(':'))
const emit = () => listeners.forEach(l => l())
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)

/** Keeps unchanged parts identical, so a background refresh does not reset a form being edited. */
function reuse(prev: unknown, next: unknown): unknown {
  if (same(prev, next)) return prev
  if (!prev || !next || typeof prev !== 'object' || typeof next !== 'object' || Array.isArray(next)) return next
  const old = prev as Record<string, unknown>
  return Object.fromEntries(Object.entries(next).map(([k, v]) => [k, same(old[k], v) ? old[k] : v]))
}

function store(key: PageKey, data: unknown, mySeq: number) {
  if (mySeq <= (clearedAt.get(groupOf(key)) ?? 0)) return
  const prev = entries.get(key)
  if (prev && prev.seq > mySeq) return
  entries.set(key, { data: reuse(prev?.data, data), seq: mySeq, at: Date.now() })
  emit()
}

export const pageCache = {
  subscribe(listener: () => void) {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  },

  peek<T>(key: PageKey): T | undefined {
    return entries.get(key)?.data as T | undefined
  },

  put(key: PageKey, data: unknown) {
    store(key, data, ++seq)
  },

  /** A save in this tab happened after this copy was requested. */
  isOutdated(key: PageKey): boolean {
    const e = entries.get(key)
    return !!e && e.seq <= (outdatedAt.get(groupOf(key)) ?? 0)
  },

  isFresh(key: PageKey): boolean {
    const e = entries.get(key)
    return !!e && !pageCache.isOutdated(key) && Date.now() - e.at < FRESH_MS
  },

  /** Fetches into the cache. Without `force`, a fresh copy or a request already under way is reused. */
  async load(key: PageKey, fetcher: () => Promise<unknown>, force = false): Promise<void> {
    if (!force) {
      if (pageCache.isFresh(key)) return
      const pending = inflight.get(key)
      if (pending && pending.seq > (outdatedAt.get(groupOf(key)) ?? 0)) {
        await pending.promise
        return
      }
    }
    const mySeq = ++seq
    const promise = fetcher()
    inflight.set(key, { seq: mySeq, promise })
    try {
      store(key, await promise, mySeq)
    } finally {
      if (inflight.get(key)?.seq === mySeq) inflight.delete(key)
    }
  },

  /** After a save: the copies stay visible, but the next visit asks the server again. */
  markOutdated(...groups: PageGroup[]) {
    const now = ++seq
    groups.forEach(g => outdatedAt.set(g, now))
    emit()
  },

  /** Forgets the copies entirely, including answers still on their way. */
  clear(...groups: PageGroup[]) {
    const now = ++seq
    groups.forEach(g => { clearedAt.set(g, now); outdatedAt.set(g, now) })
    for (const key of [...entries.keys()]) if (groups.includes(groupOf(key) as PageGroup)) entries.delete(key)
    emit()
  }
}
