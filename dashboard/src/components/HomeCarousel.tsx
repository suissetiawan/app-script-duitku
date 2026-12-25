import { Children, useCallback, useRef, useState, type ReactNode } from 'react'
import { activeSlide } from '@/lib/carousel'
import { cn } from '@/lib/utils'

/**
 * On phones: one full-width card per view, swiped sideways, with pager dots, so no card is
 * squeezed into half a screen. From sm up every card is visible in a grid and the dots go away.
 */
export function HomeCarousel({ children, label }: { children: ReactNode; label: string }) {
  const slides = Children.toArray(children)
  const three = slides.length === 3
  const trackRef = useRef<HTMLDivElement>(null)
  const [active, setActive] = useState(0)
  const current = Math.min(active, slides.length - 1)

  const onScroll = useCallback(() => {
    const el = trackRef.current
    const first = el?.firstElementChild as HTMLElement | null
    if (!el || !first) return
    setActive(activeSlide({
      scrollLeft: el.scrollLeft,
      slideWidth: first.offsetWidth,
      gap: parseFloat(getComputedStyle(el).columnGap) || 0,
      count: slides.length,
      atEnd: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2
    }))
  }, [slides.length])

  function goTo(index: number) {
    const slide = trackRef.current?.children[index] as HTMLElement | undefined
    slide?.scrollIntoView({ inline: 'start', block: 'nearest' })
  }

  return (
    <section aria-roledescription="carousel" aria-label={label}>
      <div
        ref={trackRef}
        onScroll={onScroll}
        className={cn(
          // The gap is a little wider than the side padding, so no edge of the next card shows.
          // The vertical padding keeps the card outline from being clipped by the scroll area.
          'relative -mx-4 -my-1 flex snap-x snap-mandatory scroll-px-4 gap-4.5 overflow-x-auto overscroll-x-contain px-4 py-1',
          '[scrollbar-width:none] motion-safe:scroll-smooth [&::-webkit-scrollbar]:hidden',
          'sm:m-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:p-0',
          three && 'lg:grid-cols-3'
        )}
      >
        {slides.map((slide, i) => (
          <div
            key={i}
            role="group"
            aria-label={`${i + 1} dari ${slides.length}`}
            className={cn('w-full shrink-0 snap-start sm:w-auto', three && i === 0 && 'sm:col-span-2 lg:col-span-1')}
          >
            {slide}
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="mt-2 -mb-2 flex justify-center sm:hidden">
          {slides.map((_, i) => (
            <button
              key={i}
              type="button"
              aria-current={i === current}
              aria-label={`Kartu ${i + 1}`}
              onClick={() => goTo(i)}
              className="flex h-6 min-w-6 items-center justify-center rounded-full focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              <span className={cn('h-1.5 rounded-full transition-[width]', i === current ? 'w-5 bg-primary' : 'w-1.5 bg-muted-foreground/40')} />
            </button>
          ))}
        </div>
      )}
    </section>
  )
}
