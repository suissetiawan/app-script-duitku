/** Shorter than this and a cached start flashes the splash instead of showing it. */
export const SPLASH_MIN_MS = 700
/** Longest wait for the intro animation, in case the browser pauses it (background tab). */
const INTRO_MAX_MS = 2500
/** Same as the leaving transition in index.html, delay included. */
const FADE_MS = 700

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))

/** How long to keep the splash, given the time since the page started loading. */
export function splashDelay(elapsedMs: number): number {
  return Math.max(0, Math.round(SPLASH_MIN_MS - elapsedMs))
}

/** Resolves when the one-off intro has played; the endless idle float is ignored. */
function introDone(el: HTMLElement): Promise<unknown> {
  const intro = el.getAnimations?.({ subtree: true }).filter(a => a.effect?.getComputedTiming().iterations !== Infinity) ?? []
  return Promise.race([Promise.allSettled(intro.map(a => a.finished)), wait(INTRO_MAX_MS)])
}

/** Fades out and removes the splash from index.html. Once the intro has played, a slow start gets no extra wait. */
export async function hideSplash() {
  const el = document.getElementById('splash')
  if (!el) return
  await Promise.all([wait(splashDelay(performance.now())), introDone(el)])
  el.classList.add('is-leaving')
  await wait(FADE_MS)
  el.remove()
}
