/**
 * A touchpad pinch arrives as a `wheel` event with `ctrlKey`. Over the Konva canvas the stage zooms it,
 * but floating controls are DOM overlays, so the browser would zoom the whole page. This guard blocks
 * the page zoom and forwards the pinch to the canvas under the pointer.
 */

/** Marks an element that zooms on ctrl+wheel itself; the guard leaves events inside it alone. */
export const WHEEL_ZOOM_OWNER_ATTRIBUTE = 'data-wheel-zoom-owner'

const KONVA_CONTENT_SELECTOR = '.konvajs-content'

function isKonvaCanvas(element: Element): boolean {
  return element instanceof HTMLCanvasElement && element.closest(KONVA_CONTENT_SELECTOR) !== null
}

export function handleEditorPinchZoomWheel(event: WheelEvent): void {
  if (!event.ctrlKey) return
  const target = event.target
  if (!(target instanceof Element)) return
  if (target.closest(KONVA_CONTENT_SELECTOR)) return
  if (target.closest(`[${WHEEL_ZOOM_OWNER_ATTRIBUTE}]`)) return

  event.preventDefault()
  // A dialog over the canvas must not zoom the canvas behind it.
  if (target.closest('[role="dialog"], [data-app-modal-backdrop]')) return

  const canvas = document.elementsFromPoint(event.clientX, event.clientY).find(isKonvaCanvas)
  if (!canvas) return
  canvas.dispatchEvent(
    new WheelEvent('wheel', {
      bubbles: true,
      cancelable: true,
      clientX: event.clientX,
      clientY: event.clientY,
      screenX: event.screenX,
      screenY: event.screenY,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      deltaZ: event.deltaZ,
      deltaMode: event.deltaMode,
      ctrlKey: true,
      shiftKey: event.shiftKey,
      altKey: event.altKey,
      metaKey: event.metaKey,
    }),
  )
}
