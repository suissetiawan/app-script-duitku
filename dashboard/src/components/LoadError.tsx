import { Button } from '@/components/ui/button'
import { NumiMascot } from '@/components/brand'

/** Shown instead of a page that could not be loaded, so missing numbers never look like Rp0. */
export function LoadError({ onRetry }: { onRetry: () => void }) {
  return (
    <div role="alert" className="flex flex-col items-center gap-3 py-16 text-sm text-muted-foreground">
      <NumiMascot mood="sad" size={64} />
      Datanya belum bisa dimuat.
      <Button variant="outline" onClick={onRetry}>Coba lagi</Button>
    </div>
  )
}
