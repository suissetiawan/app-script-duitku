import { Children, useCallback, useRef, useState, type ReactNode } from 'react'
import { activeSlide } from '@/lib/carousel'
import { cn } from '@/lib/utils'

// Static class names so Tailwind can see them.
const DESKTOP_COLS: Record<number, string> = { 1: 'lg:grid-cols-1', 2: 'lg:grid-cols-2', 3: 'lg:grid-cols-3', 4: 'lg:grid-cols-4' }

/**
 * Banner-style row of cards. On phones and tablets it is a swipeable scroll-snap track
 * (one full-width card per view on phones, two on tablets) with pager dots; on large screens every card is shown
 * side by side and the dots disappear.
 */
export function HomeCarousel({ children, label }: { children: ReactNode; label: string }) {
  const slides = Children.toArray(children)
  const trackRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)

  const onScroll = useCallback(() => {
    const el = trackRef.current
    const first = el?.firstElementChild as HTMLElement | null
    if (!el || !first) return
    const next = activeSlide({
      scrollLeft: el.scrollLeft,
      slideWidth: first.offsetWidth,
      gap: parseFloat(getComputedStyle(el).columnGap) || 0,
      count: slides.length,
      atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
    })
    setActive(curr => (curr === next ? curr : next))
  }, [slides.length])

  function goTo(index: number) {
    const slide = trackRef.current?.children[index] as HTMLElement | undefined
    slide?.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' })
  }

  return (
    <section aria-roledescription="carousel" aria-label={label} className="space-y-2.5">
      <div
        ref={trackRef}
        onScroll={onScroll}
        className={cn(
          // gap = side padding, so the next card starts exactly at the screen edge (no peek).
          'relative -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-1 sm:-mx-6 sm:scroll-px-6 sm:gap-6 sm:px-6',
          'overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden',
          'lg:mx-0 lg:grid lg:gap-6 lg:overflow-visible lg:px-0 lg:pb-0',
          DESKTOP_COLS[Math.min(4, Math.max(1, slides.length))]
        )}
      >
        {slides.map((slide, i) => (
          <div
            key={i}
            role="group"
            aria-roledescription="slide"
            aria-label={`${i + 1} dari ${slides.length}`}
            className="w-full shrink-0 snap-start sm:w-[calc(50%-12px)] lg:w-auto"
          >
            {slide}
          </div>
        ))}
      </div>
      <div className="flex justify-center gap-1.5 lg:hidden" role="tablist" aria-label="Pilih kartu">
        {slides.map((_, i) => (
          <button
            key={i}
            type="button"
            role="tab"
            aria-selected={i === active}
            aria-label={`Kartu ${i + 1}`}
            onClick={() => goTo(i)}
            className={cn(
              'h-1.5 rounded-full transition-all focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none',
              i === active ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/30'
            )}
          />
        ))}
      </div>
    </section>
  )
}
