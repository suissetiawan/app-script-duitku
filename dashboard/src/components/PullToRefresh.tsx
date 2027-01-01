import { useEffect, useRef, useState, type RefObject } from 'react'
import { RefreshCw } from 'lucide-react'
import { EDIT_TAP_RADIUS } from '@/lib/editTap'
import { cn } from '@/lib/utils'

const TRIGGER_AT = 56
const MAX_PULL = 88
const SETTLE_AT = 48

interface Props {
  scrollRef: RefObject<HTMLDivElement | null>
  onRefresh: () => Promise<void>
}

/**
 * Native-style mobile pull-to-refresh indicator attached to the app-shell scroll container.
 * Active only below the `sm` breakpoint when scrolled to the top (`scrollTop <= 1`).
 */
export function PullToRefresh({ scrollRef, onRefresh }: Props) {
  const [pull, setPull] = useState(0)
  const [refreshing, setRefreshing] = useState(false)
  const pullRef = useRef(0)
  const refreshingRef = useRef(false)
  const onRefreshRef = useRef(onRefresh)
  useEffect(() => { onRefreshRef.current = onRefresh }, [onRefresh])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    let tracking: { x: number; y: number; active: boolean; threshold: number } | null = null

    function onTouchStart(e: TouchEvent) {
      if (window.innerWidth >= 640 || refreshingRef.current || e.touches.length !== 1) return
      if (!el || el.scrollTop > 1) return
      if (e.target instanceof Element && e.target.closest('[data-slot="tabs-list"], [role="dialog"]')) return
      const t = e.touches[0]
      const editRow = e.target instanceof Element && e.target.closest('[data-edit-row]')
      tracking = { x: t.clientX, y: t.clientY, active: false, threshold: editRow ? EDIT_TAP_RADIUS + 1 : 6 }
    }

    function onTouchMove(e: TouchEvent) {
      if (!tracking || !el || e.touches.length !== 1) return
      const t = e.touches[0]
      const dy = t.clientY - tracking.y
      const dx = t.clientX - tracking.x

      if (!tracking.active) {
        if (Math.abs(dy) < tracking.threshold && Math.abs(dx) < tracking.threshold) return
        if (dy <= 0 || Math.abs(dx) >= dy || el.scrollTop > 1) {
          tracking = null
          return
        }
        tracking.active = true
      }

      if (dy <= 0) {
        pullRef.current = 0
        setPull(0)
        return
      }

      e.preventDefault()
      const damped = Math.min(MAX_PULL, Math.round(dy * 0.45))
      pullRef.current = damped
      setPull(damped)
    }

    async function onTouchEnd() {
      if (!tracking) return
      const readyToRefresh = tracking.active && pullRef.current >= TRIGGER_AT
      tracking = null

      if (!readyToRefresh) {
        pullRef.current = 0
        setPull(0)
        return
      }

      refreshingRef.current = true
      setRefreshing(true)
      pullRef.current = SETTLE_AT
      setPull(SETTLE_AT)
      try {
        await Promise.all([
          onRefreshRef.current(),
          new Promise<void>(resolve => setTimeout(resolve, 350))
        ])
      } finally {
        refreshingRef.current = false
        pullRef.current = 0
        setRefreshing(false)
        setPull(0)
      }
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: true })
    el.addEventListener('touchcancel', onTouchEnd, { passive: true })
    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchEnd)
    }
  }, [scrollRef])

  const height = refreshing ? SETTLE_AT : pull
  const progress = Math.min(1, pull / TRIGGER_AT)
  const ready = pull >= TRIGGER_AT

  return (
    <div
      aria-hidden={height === 0}
      style={{ height }}
      className={cn(
        'flex items-center justify-center overflow-hidden sm:hidden',
        (refreshing || pull === 0) && 'transition-[height] duration-200 ease-out'
      )}
    >
      <div
        style={{
          opacity: refreshing ? 1 : Math.min(1, progress * 1.15),
          transform: refreshing ? 'scale(1)' : `scale(${0.75 + progress * 0.25})`
        }}
        className={cn(
          'flex size-9 items-center justify-center rounded-full border bg-card shadow-xs transition-colors',
          (ready || refreshing) ? 'text-primary' : 'text-muted-foreground'
        )}
      >
        <RefreshCw
          style={refreshing ? undefined : { transform: `rotate(${Math.round(progress * 270)}deg)` }}
          className={cn('size-4', refreshing && 'animate-spin')}
        />
      </div>
    </div>
  )
}
