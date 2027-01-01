import { useEffect, useRef } from 'react'
import { createWheelSwipe, swipeStep } from '@/lib/swipeStep'
import { cn } from '@/lib/utils'
import { CardFace, cardColor, type WalletCard } from './CardFace'

interface Props {
  cards: (WalletCard & { account_id: string })[]
  index: number
  onSelect: (id: string) => void
}

export function CardStack({ cards, index, onSelect }: Props) {
  const start = useRef<{ x: number; y: number } | null>(null)
  const swiped = useRef(false)
  const surface = useRef<HTMLDivElement>(null)
  const frontCard = useRef<HTMLDivElement>(null)
  const wheel = useRef(createWheelSwipe())
  const layers = Math.min(cards.length, 4)

  function releaseDrag() {
    start.current = null
    const card = frontCard.current
    if (!card) return
    card.style.removeProperty('transition-duration')
    card.style.removeProperty('translate')
  }

  useEffect(() => {
    const element = surface.current
    if (!element || cards.length < 2) return
    function handleWheel(event: WheelEvent) {
      if (event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const unit = event.deltaMode === 0 ? 1 : event.deltaMode === 1 ? 16 : 100
      const step = wheel.current(event.deltaX * unit, event.deltaY * unit, event.timeStamp)
      if (!step) return
      onSelect(cards[(index + step + cards.length) % cards.length].account_id)
    }
    element.addEventListener('wheel', handleWheel, { passive: false })
    return () => element.removeEventListener('wheel', handleWheel)
  }, [cards, index, onSelect])

  return (
    <div className="mx-auto w-full min-w-0 max-w-md">
      <div
        ref={surface}
        className={cn('relative isolate select-none', layers > 1 && 'cursor-grab touch-none active:cursor-grabbing')}
        style={{ height: 152 + (layers - 1) * 48 }}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0 || layers < 2) return
          swiped.current = false
          start.current = { x: event.clientX, y: event.clientY }
          if (event.target instanceof Element) event.target.setPointerCapture(event.pointerId)
        }}
        onDragStart={event => event.preventDefault()}
        onPointerMove={event => {
          const card = frontCard.current
          if (!event.isPrimary || !start.current || !card || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
          const dx = event.clientX - start.current.x
          const dy = event.clientY - start.current.y
          const distance = Math.hypot(dx, dy)
          if (distance > 7) swiped.current = true
          const damping = 0.45 / (1 + distance / 110)
          card.style.transitionDuration = '0ms'
          card.style.translate = `${dx * damping}px ${dy * damping}px`
        }}
        onPointerCancel={releaseDrag}
        onPointerUp={event => {
          if (!event.isPrimary || !start.current) return
          const dx = event.clientX - start.current.x
          const dy = event.clientY - start.current.y
          releaseDrag()
          const step = swipeStep(dx, dy)
          if (!step) return
          swiped.current = true
          onSelect(cards[(index + step + cards.length) % cards.length].account_id)
        }}
        onClickCapture={event => {
          if (swiped.current && event.detail > 0) event.stopPropagation()
        }}
      >
        {cards.map((card, position) => {
          const depth = (position - index + cards.length) % cards.length
          if (depth >= layers) return null
          const front = depth === 0
          return (
            <div
              key={card.account_id}
              ref={front ? frontCard : undefined}
              className={cn(
                'absolute inset-x-0 bottom-0 h-[152px] overflow-hidden rounded-xl ring-1 ring-background/50 motion-safe:transition-[transform,translate] motion-safe:duration-300 motion-safe:ease-[cubic-bezier(0.22,1,0.36,1)]',
                cardColor(card.card_style, position)
              )}
              style={{ transform: `translateY(${-depth * 48}px) scaleX(${1 - depth * 0.03})`, zIndex: layers - depth }}
            >
              <CardFace card={front ? card : { ...card, total_outstanding: undefined }} />
              {layers > 1 && (
                <button type="button" aria-label={front ? 'Kartu berikutnya' : `Tampilkan ${card.account_name}`}
                  className={cn('absolute inset-x-0 top-0 cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-4',
                    front ? 'h-full rounded-xl' : 'h-12 rounded-t-xl hover:bg-current/5')}
                  onClick={() => onSelect(front ? cards[(index + 1) % cards.length].account_id : card.account_id)} />
              )}
            </div>
          )
        })}
      </div>
      {cards.length > 1 && (
        <div className="flex flex-wrap justify-center">
          {cards.map((card, position) => (
            <button key={card.account_id} type="button" aria-label={`Pilih ${card.account_name}`}
              aria-current={position === index} onClick={() => onSelect(card.account_id)}
              className="grid size-11 cursor-pointer place-items-center rounded-full focus-visible:outline-ring">
              <span className={cn('h-2 rounded-full', position === index ? 'w-5 bg-primary' : 'w-2 bg-muted-foreground/40')} />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
