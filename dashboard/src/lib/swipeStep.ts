export function swipeStep(dx: number, dy: number) {
  const distance = Math.abs(dx) > Math.abs(dy) ? dx : dy
  if (Math.abs(distance) < 24) return 0
  return distance < 0 ? 1 : -1
}

export function createWheelSwipe() {
  let lastTime = -Infinity
  let previous = 0
  let distance = 0
  let moved = false
  let slowing = false

  return (dx: number, dy: number, time: number) => {
    const delta = Math.abs(dx) > Math.abs(dy) ? dx : dy
    if (!delta) return 0
    const speed = Math.abs(delta)
    const renewed = slowing && speed >= 4 && speed > Math.abs(previous) * 1.5
    if (time - lastTime > 55 || delta * previous < 0 || renewed) {
      distance = 0
      moved = false
      slowing = false
    } else if (moved && speed < Math.abs(previous)) {
      slowing = true
    }
    previous = delta
    lastTime = time
    if (moved) return 0
    distance += delta
    const step = swipeStep(-distance, 0)
    moved = step !== 0
    return step
  }
}
