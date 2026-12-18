import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

const MARGIN_PX = 8
const GAP_PX = 6
export const CORE_POPOVER_ATTRIBUTE = 'data-core-colour-popover'
/** Open popovers, innermost last: Esc closes only the innermost. */
const openPopovers: symbol[] = []

/**
 * A small floating panel in a body portal, anchored to a button. `side` places it beside the
 * properties panel (to its left, else its right) and falls back to below the anchor, clamped to the
 * viewport, so it also fits a narrow or mobile layout. Esc and a click outside close it; Esc is
 * taken in the capture phase so a picker inside a list closes first and the editor never sees it.
 */
export function AnchoredPopover({
  anchor,
  placement,
  onClose,
  ariaLabel,
  testId,
  className = '',
  children,
}: {
  anchor: HTMLElement
  placement: 'side' | 'below'
  onClose: () => void
  ariaLabel: string
  testId?: string
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [position, setPosition] = useState<{ left: number; top: number } | null>(null)
  const ownerDocument = anchor.ownerDocument
  const view = ownerDocument.defaultView ?? window

  useLayoutEffect(() => {
    const popover = ref.current
    if (!popover) return
    const size = popover.getBoundingClientRect()
    const rect = anchor.getBoundingClientRect()
    const width = view.innerWidth
    const height = view.innerHeight
    let left = rect.left
    let top = rect.bottom + GAP_PX
    if (placement === 'side') {
      const panel = anchor.closest<HTMLElement>('[data-app-scroll="true"], aside')?.getBoundingClientRect() ?? rect
      if (panel.left - GAP_PX - size.width >= MARGIN_PX) {
        left = panel.left - GAP_PX - size.width
        top = rect.top
      } else if (panel.right + GAP_PX + size.width <= width - MARGIN_PX) {
        left = panel.right + GAP_PX
        top = rect.top
      }
    }
    if (top + size.height > height - MARGIN_PX) top = Math.max(MARGIN_PX, Math.min(top, rect.top - size.height - GAP_PX), height - size.height - MARGIN_PX)
    left = Math.max(MARGIN_PX, Math.min(left, width - size.width - MARGIN_PX))
    setPosition({ left, top: Math.max(MARGIN_PX, top) })
  }, [anchor, placement, view, children])

  useEffect(() => {
    const id = Symbol('core-colour-popover')
    openPopovers.push(id)
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node
      if (ref.current?.contains(target) || anchor.contains(target)) return
      // A picker opened from this list is outside the list's element but belongs to it.
      if (target instanceof Element && target.closest(`[${CORE_POPOVER_ATTRIBUTE}]`) && placement === 'side') return
      onClose()
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || openPopovers.at(-1) !== id) return
      event.stopPropagation()
      onClose()
    }
    ownerDocument.addEventListener('pointerdown', onPointerDown, true)
    ownerDocument.addEventListener('keydown', onKeyDown, true)
    return () => {
      openPopovers.splice(openPopovers.indexOf(id), 1)
      ownerDocument.removeEventListener('pointerdown', onPointerDown, true)
      ownerDocument.removeEventListener('keydown', onKeyDown, true)
    }
  }, [anchor, onClose, ownerDocument, placement])

  return createPortal(
    <div
      ref={ref}
      role="dialog"
      aria-label={ariaLabel}
      data-testid={testId}
      {...{ [CORE_POPOVER_ATTRIBUTE]: '' }}
      data-app-scroll="true"
      className={`fixed z-[1200] max-h-[min(70vh,32rem)] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-md border border-gray-200 bg-white p-2 text-sm shadow-lg dark:border-gray-600 dark:bg-gray-800 ${className}`}
      style={{ left: position?.left ?? -9999, top: position?.top ?? -9999, visibility: position ? 'visible' : 'hidden' }}
    >
      {children}
    </div>,
    ownerDocument.body
  )
}
