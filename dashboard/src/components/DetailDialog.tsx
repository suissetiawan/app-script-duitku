import type { ReactNode } from 'react'
import { ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CardHeader, CardTitle } from '@/components/ui/card'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { InfoTip } from '@/components/settings/shared'

/** Card title with one arrow that opens the details. Everything secondary lives behind it. */
export function OpenableHeader({ title, icon, onOpen }: { title: string; icon?: ReactNode; onOpen?: () => void }) {
  return (
    <CardHeader className="flex flex-row items-center justify-between">
      <CardTitle className="flex min-w-0 items-center gap-1.5">{icon}<span className="truncate">{title}</span></CardTitle>
      {onOpen && (
        // 44px target; the negative margin keeps the arrow on the card's edge and the title row compact.
        <Button type="button" variant="ghost" aria-label={`Lihat detail ${title}`} onClick={onOpen} className="-my-3 -mr-3 size-11 p-0 text-muted-foreground sm:size-11">
          <ChevronRight className="size-4" />
        </Button>
      )}
    </CardHeader>
  )
}

/** The details screen: a dialog that scrolls inside itself on small screens. */
export function DetailDialog({ open, onOpenChange, title, info, children }: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  /** Explanation behind ⓘ next to the title. */
  info?: ReactNode
  children: ReactNode
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex items-center gap-1.5">
            <DialogTitle>{title}</DialogTitle>
            {info && <InfoTip label={title}>{info}</InfoTip>}
          </div>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  )
}
