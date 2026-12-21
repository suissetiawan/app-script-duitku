/**
 * Desktop grid for the carousel: up to 4 cards share one row; 5 or more wrap over
 * 3 columns (a 6-column grid) and the last row stretches to fill the full width.
 * Returns the grid class and each slide's column span.
 */
export function desktopLayout(count: number): { grid: string; spans: string[] } {
  const ONE_ROW = ['', 'lg:grid-cols-1', 'lg:grid-cols-2', 'lg:grid-cols-3', 'lg:grid-cols-4']
  if (count <= 4) return { grid: ONE_ROW[Math.max(1, count)], spans: Array(count).fill('') }
  const rest = count % 3
  const lastRow = count - rest
  const spans = Array.from({ length: count }, (_, i) =>
    rest > 0 && i >= lastRow ? (rest === 1 ? 'lg:col-span-6' : 'lg:col-span-3') : 'lg:col-span-2')
  return { grid: 'lg:grid-cols-6', spans }
}

/**
 * Which slide of a horizontal scroll-snap carousel is showing, for the pager dots.
 * The last slide can never snap to the start edge (the track ends first), so
 * "scrolled to the very end" always means the last slide.
 */
export function activeSlide(o: { scrollLeft: number; slideWidth: number; gap: number; count: number; atEnd: boolean }): number {
  const { scrollLeft, slideWidth, gap, count, atEnd } = o
  if (count <= 0 || slideWidth <= 0) return 0
  if (atEnd) return count - 1
  const index = Math.round(scrollLeft / (slideWidth + gap))
  return Math.min(count - 1, Math.max(0, index))
}
