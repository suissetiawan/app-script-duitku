import { useState } from 'react'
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
}

export function MonthPicker({ value, onChange, period }: Props) {
  const [open, setOpen] = useState(false)
  const [year, setYear] = useState(() => Number(value.slice(0, 4)))
  const current = periodForDate(new Date(), period)
  const payday = isCustomPayday(period)
  const range = payday ? periodRange(value, period) : null

  function pick(monthIndex: number) {
    onChange(`${year}-${String(monthIndex + 1).padStart(2, '0')}`)
    setOpen(false)
  }

  return (
    <div className="flex items-center gap-1">
      <Button variant="ghost" size="icon" aria-label="Bulan sebelumnya" onClick={() => onChange(shiftMonth(value, -1))}>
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
          render={<Button variant="outline" className="min-w-36 justify-center font-medium tabular-nums capitalize" />}
        >
          {range ? `${monthLabel(value, 'short')} · ${shortRange(range.from, range.to)}` : monthLabel(value)}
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
      <Button variant="ghost" size="icon" aria-label="Bulan berikutnya" onClick={() => onChange(shiftMonth(value, 1))}>
        <ChevronRight />
      </Button>
    </div>
  )
}
