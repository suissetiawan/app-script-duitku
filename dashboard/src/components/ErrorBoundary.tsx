import { Component, type ReactNode } from 'react'
import { NumiMascot } from '@/components/brand'
import { Button } from '@/components/ui/button'

/** Keeps a single broken component from blanking the whole dashboard. */
export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  componentDidCatch(error: Error) {
    console.error('Dashboard error:', error)
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <main className="flex min-h-svh items-center justify-center bg-background px-4">
        <div className="max-w-sm space-y-3 text-center">
          <NumiMascot mood="sad" size={88} className="mx-auto" />
          <h1 className="text-base font-semibold">Waduh, tampilannya bermasalah</h1>
          <p className="text-sm text-muted-foreground">Muat ulang halaman ya. Datamu aman kok.</p>
          <Button onClick={() => location.reload()}>Muat ulang</Button>
        </div>
      </main>
    )
  }
}
