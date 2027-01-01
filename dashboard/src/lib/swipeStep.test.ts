import { expect, test } from 'vitest'
import { createWheelSwipe, swipeStep } from './swipeStep'

test.each([
  [-24, 0, 1],
  [0, -24, 1],
  [30, 0, -1],
  [0, 30, -1],
  [16, -45, 1],
  [42, -32, -1],
  [23, -20, 0],
  [0, 0, 0]
])('swipe (%i, %i) moves %i step', (dx, dy, expected) => {
  expect(swipeStep(dx, dy)).toBe(expected)
})

test('accepts a second swipe during the momentum tail without counting the tail twice', () => {
  const wheel = createWheelSwipe()
  const deltas = [12, 18, 40, 28, 15, 6, 2, 9, 20, 14, 5]
  expect(deltas.map((dy, i) => wheel(0, dy, i * 10))).toEqual([0, 1, 0, 0, 0, 0, 0, 0, 1, 0, 0])
})

test('accepts quick consecutive swipes and immediate reversal', () => {
  const wheel = createWheelSwipe()
  expect(wheel(45, 0, 0)).toBe(1)
  expect(wheel(45, 0, 80)).toBe(1)
  expect(wheel(-45, 0, 95)).toBe(-1)
})
