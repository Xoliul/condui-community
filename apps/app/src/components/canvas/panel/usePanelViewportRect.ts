import { useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { useInitialCanvasSize } from '@/components/layout/initialCanvasSize'
import { useCanvasWindow } from '@/components/viewport/ViewportContext'

/** Sync re-measures that may change the rect in a row before measuring is deferred to the next frame. */
const MAX_SYNC_RECT_CHANGES = 20

/** Keep DOM viewport geometry in committed state for surface culling and HTML overlays. */
export function usePanelViewportRect(containerRef: RefObject<HTMLDivElement | null>) {
  const initialSize = useInitialCanvasSize()
  const window = useCanvasWindow()
  const [rect, setRect] = useState(() => ({
    left: 0,
    top: 0,
    width: initialSize?.width ?? window.innerWidth,
    height: initialSize?.height ?? window.innerHeight,
  }))
  const lastRect = useRef(rect)
  // Consecutive commits in which the layout effect itself changed the rect. If the panel's own content
  // moves the container after every render (a scrollbar flipping, say) this would recurse until React
  // aborts with "Maximum update depth exceeded" (#185); past the limit measuring waits for the next frame.
  const syncChangeStreak = useRef(0)
  const subscription = useRef<{
    element: HTMLDivElement
    measure: () => boolean
    dispose: () => void
  } | null>(null)
  // Layout can move the container without resizing it; retain native subscriptions
  // across those commits and replace them only when the actual DOM node changes.
  useLayoutEffect(() => {
    const element = containerRef.current
    if (subscription.current?.element !== element) {
      subscription.current?.dispose()
      subscription.current = null
    }
    if (!element) return undefined
    if (!subscription.current) {
      const measure = () => {
        const next = element.getBoundingClientRect()
        const width = element.clientWidth,
          height = element.clientHeight
        const previous = lastRect.current
        if (
          previous.left === next.left &&
          previous.top === next.top &&
          previous.width === width &&
          previous.height === height
        ) {
          return false
        }
        const updated = { left: next.left, top: next.top, width, height }
        lastRect.current = updated
        setRect(updated)
        return true
      }
      const observer = new ResizeObserver(() => {
        measure()
      })
      observer.observe(element)
      const ownerWindow = element.ownerDocument.defaultView
      const onScroll = () => {
        measure()
      }
      ownerWindow?.addEventListener('scroll', onScroll, true)
      subscription.current = {
        element,
        measure,
        dispose: () => {
          observer.disconnect()
          ownerWindow?.removeEventListener('scroll', onScroll, true)
        },
      }
    }
    const { measure } = subscription.current
    if (syncChangeStreak.current >= MAX_SYNC_RECT_CHANGES) {
      syncChangeStreak.current = 0
      const frame = requestAnimationFrame(() => {
        measure()
      })
      return () => cancelAnimationFrame(frame)
    }
    syncChangeStreak.current = measure() ? syncChangeStreak.current + 1 : 0
    return undefined
  })
  useLayoutEffect(
    () => () => {
      subscription.current?.dispose()
      subscription.current = null
    },
    []
  )
  return rect
}
