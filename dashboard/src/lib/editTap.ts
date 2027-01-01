export const EDIT_TAP_RADIUS = 12

type Point = Pick<Touch, 'clientX' | 'clientY'>

export function withinEditTap(start: Point, end: Point) {
  return Math.hypot(end.clientX - start.clientX, end.clientY - start.clientY) <= EDIT_TAP_RADIUS
}
