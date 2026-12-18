/** In a hidden tab no frame comes, so the wait has an end. */
const LONGEST_WAIT_MS = 100

/** Resolves once the browser has painted what is on screen now. */
export function afterNextPaint(): Promise<void> {
  return new Promise((resolve) => {
    const fallback = setTimeout(resolve, LONGEST_WAIT_MS)
    requestAnimationFrame(() => {
      clearTimeout(fallback)
      setTimeout(resolve, 0)
    })
  })
}
