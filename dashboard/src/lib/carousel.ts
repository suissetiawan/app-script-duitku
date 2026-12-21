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
