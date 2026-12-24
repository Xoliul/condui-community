import type { CanvasType } from '@/types/ui'

let sessionHiddenCanvasTypes: ReadonlySet<CanvasType> = new Set()

/**
 * Canvases the open project may not show (a shared link without its floor plan).
 * Pass an empty list again when leaving that project.
 */
export function setSessionHiddenCanvasTypes(types: readonly CanvasType[]): void {
  sessionHiddenCanvasTypes = new Set(types)
}

export function isSessionHiddenCanvasType(type: CanvasType): boolean {
  return sessionHiddenCanvasTypes.has(type)
}

export function hasSessionHiddenCanvasTypes(): boolean {
  return sessionHiddenCanvasTypes.size > 0
}
