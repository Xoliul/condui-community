/** Suppress the synthetic Konva element tap after an owned touch interaction. */
export function suppressNextCanvasElementTap(targetWindow: Window): void {
  const tapWindow = targetWindow as Window & { __eendraSuppressNextElementTap?: boolean }
  tapWindow.__eendraSuppressNextElementTap = true
}

/** Consume a previously suppressed synthetic Konva tap, when present. */
export function consumeNextCanvasElementTapSuppression(targetWindow: Window): boolean {
  const tapWindow = targetWindow as Window & { __eendraSuppressNextElementTap?: boolean }
  if (!tapWindow.__eendraSuppressNextElementTap) return false
  tapWindow.__eendraSuppressNextElementTap = false
  return true
}
