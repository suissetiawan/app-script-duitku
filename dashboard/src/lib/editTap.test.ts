import { expect, test } from 'vitest'
import { withinEditTap } from './editTap'

test('allows small finger movement but rejects scrolling and diagonal drags', () => {
  const start = { clientX: 100, clientY: 100 }
  expect(withinEditTap(start, start)).toBe(true)
  expect(withinEditTap(start, { clientX: 100, clientY: 112 })).toBe(true)
  expect(withinEditTap(start, { clientX: 110, clientY: 110 })).toBe(false)
  expect(withinEditTap(start, { clientX: 100, clientY: 65 })).toBe(false)
})
