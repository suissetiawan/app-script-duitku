import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { pageCache, type PageKey } from './pageCache'

interface Options<T> {
  key: PageKey
  /** `force` is true for pull to refresh and after a save. */
  fetch: (force: boolean) => Promise<T>
  enabled?: boolean
  onError: (err: unknown) => void
}

/** Page data from the cache at once, refreshed from the server only when needed. */
export function usePageData<T>({ key, fetch, enabled = true, onError }: Options<T>) {
  const data = useSyncExternalStore(pageCache.subscribe, () => pageCache.peek<T>(key))
  const [loadingKey, setLoadingKey] = useState<PageKey | null>(() => (enabled && !pageCache.isFresh(key) ? key : null))
  const [failedKey, setFailedKey] = useState<PageKey | null>(null)
  const latest = useRef({ key, fetch, onError })
  const loads = useRef(0)
  useEffect(() => { latest.current = { key, fetch, onError } })

  const load = useCallback(async (force: boolean, onFail?: (err: unknown) => void) => {
    const mine = ++loads.current
    setLoadingKey(!force && pageCache.isFresh(key) ? null : key)
    setFailedKey(null)
    try {
      await pageCache.load(key, () => latest.current.fetch(force), force)
    } catch (err) {
      if (loads.current === mine) setFailedKey(key)
      if (latest.current.key === key) (onFail ?? latest.current.onError)(err)
    } finally {
      if (loads.current === mine) setLoadingKey(null)
    }
  }, [key])

  useEffect(() => { if (enabled) load(false) }, [enabled, load])

  const reload = useCallback((onFail?: (err: unknown) => void) => load(true, onFail), [load])
  const loading = loadingKey === key
  return {
    data,
    loading,
    /** The load failed and there is nothing to show; missing numbers must not look like Rp0. */
    failed: failedKey === key && data === undefined && !loading,
    /** These numbers predate a save in this tab and the new ones are on their way. */
    updating: loading && data !== undefined && pageCache.isOutdated(key),
    reload
  }
}
