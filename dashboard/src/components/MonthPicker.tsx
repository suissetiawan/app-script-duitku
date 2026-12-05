import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/utils'
import { isCustomPayday, monthLabel, monthName, periodForDate, periodRange, shiftMonth, shortRange } from '@/lib/format'
import type { PeriodConfig } from '@/lib/types'

interface Props {
  value: string
  onChange: (month: string) => void
  period?: PeriodConfig
  compactOnMobile?: boolean
  className?: string
}

export function MonthPicker({ value, onChange, period, compactOnMobile, className }: Props) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(() => Number(value.slice(0, 4)))
  const touchStart = useRef<{ x: number; y: number } | null>(null)
  const current = periodForDate(new Date(), period)
  const payday = isCustomPayday(period)
  const range = payday ? periodRange(value, period) : null

  function pick(monthIndex: number) {
    onChange(`${year}-${String(monthIndex + 1).padStart(2, '0')}`)
    setOpen(false)
  }

  return (
    <div
      onTouchStart={e => {
        if (e.touches.length !== 1) return
        touchStart.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }
      }}
      onTouchEnd={e => {
        const start = touchStart.current
        touchStart.current = null
        if (!start || e.changedTouches.length !== 1) return
        const dx = e.changedTouches[0].clientX - start.x
        const dy = e.changedTouches[0].clientY - start.y
        if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.5) {
          onChange(shiftMonth(value, dx > 0 ? -1 : 1))
        }
      }}
      className={cn('flex items-center touch-pan-y', compactOnMobile ? 'gap-0.5 sm:gap-1' : 'gap-1', className)}
    >
      <Button
        variant="ghost"
        size="icon"
        aria-label="Bulan sebelumnya"
        className={compactOnMobile ? 'size-8 sm:size-9' : undefined}
        onClick={() => onChange(shiftMonth(value, -1))}
      >
        <ChevronLeft />
      </Button>
      <Popover
        open={open}
        onOpenChange={next => {
          setOpen(next)
          if (next) setYear(Number(value.slice(0, 4)))
        }}
      >
        <PopoverTrigger
          render={
            <Button
              variant="outline"
              className={cn(
                'justify-center font-medium tabular-nums capitalize',
                compactOnMobile ? 'h-8 min-w-22 px-2.5 text-xs sm:h-9 sm:min-w-36 sm:px-3 sm:text-sm' : 'min-w-36'
              )}
            />
          }
        >
          {compactOnMobile ? (
            <>
              <span className="sm:hidden">{monthLabel(value, 'short')}</span>
              <span className="hidden sm:inline">
                {range ? `${monthLabel(value, 'short')} · ${shortRange(range.from, range.to)}` : monthLabel(value)}
              </span>
            </>
          ) : (
            range ? `${monthLabel(value, 'short')} · ${shortRange(range.from, range.to)}` : monthLabel(value)
          )}
        </PopoverTrigger>
        <PopoverContent align="center" className="w-64 p-3">
          <div className="mb-2 flex items-center justify-between">
            <Button variant="ghost" size="icon-sm" aria-label="Tahun sebelumnya" onClick={() => setYear(y => y - 1)}>
              <ChevronLeft />
            </Button>
            <span className="text-sm font-medium tabular-nums">{year}</span>
            <Button variant="ghost" size="icon-sm" aria-label="Tahun berikutnya" onClick={() => setYear(y => y + 1)}>
              <ChevronRight />
            </Button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            {Array.from({ length: 12 }, (_, i) => {
              const key = `${year}-${String(i + 1).padStart(2, '0')}`
              const selected = key === value
              return (
                <Button
                  key={key}
                  variant={selected ? 'default' : 'ghost'}
                  size="sm"
                  aria-pressed={selected}
                  onClick={() => pick(i)}
                  className={cn('capitalize', !selected && key === current && 'ring-1 ring-border')}
                >
                  {monthName(i)}
                </Button>
              )
            })}
          </div>
        </PopoverContent>
      </Popover>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Bulan berikutnya"
        className={compactOnMobile ? 'size-8 sm:size-9' : undefined}
        onClick={() => onChange(shiftMonth(value, 1))}
      >
        <ChevronRight />
      </Button>
    </div>
  )
}
