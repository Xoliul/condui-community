import type { CanvasType, ViewportLayout } from '@/types/ui'
import { hasSessionHiddenCanvasTypes, isSessionHiddenCanvasType } from './sessionHiddenCanvasTypes'
import { isStructuralCanvasEnabled } from '@/lib/structuralCanvas/availability'
/* @project-documents-strip-start */
import { isProjectDocumentsEnabled } from '@/lib/documents/availability'
/* @project-documents-strip-end */

/**
 * Replaces session-hidden canvases, preferring a canvas the layout does not show yet. With one
 * canvas left the layout becomes that single canvas. Returns the same object when nothing changes.
 */
export function withoutSessionHiddenCanvases(layout: ViewportLayout): ViewportLayout {
  if (!hasSessionHiddenCanvasTypes()) return layout
  const [only, ...others] = getAvailableCanvasTypes()
  if (only && others.length === 0) {
    const alreadySingle =
      layout.panels.length === 1 && layout.panels[0]!.canvas === only && !layout.focusReturnLayout
    if (alreadySingle) return layout
    return {
      preset: 'single',
      panels: [{ canvas: only }],
      primaryRatio: 1,
      secondaryRatio: 0.5,
      focusReturnLayout: null,
    }
  }
  const focusReturnLayout = layout.focusReturnLayout
    ? withoutSessionHiddenCanvases(layout.focusReturnLayout)
    : layout.focusReturnLayout
  const panelsHidden = layout.panels.some((panel) => isSessionHiddenCanvasType(panel.canvas))
  if (!panelsHidden && focusReturnLayout === layout.focusReturnLayout) return layout

  // 'eendraad' and 'panel' lead the list, so they are tried before the other canvases.
  const available = getAvailableCanvasTypes().sort(
    (a, b) => Number(b === 'eendraad' || b === 'panel') - Number(a === 'eendraad' || a === 'panel')
  )
  const used = new Set(layout.panels.map((panel) => panel.canvas))
  const panels = layout.panels.map((panel) => {
    if (!isSessionHiddenCanvasType(panel.canvas)) return panel
    const canvas = available.find((type) => !used.has(type)) ?? available[0]!
    used.add(canvas)
    return { ...panel, canvas }
  })
  return { ...layout, panels, focusReturnLayout }
}

/** Canvas types the current build and session can show, in switcher order. */
export function getAvailableCanvasTypes(): CanvasType[] {
  const types: CanvasType[] = ['eendraad', 'plan', 'panel']
  if (isStructuralCanvasEnabled()) types.push('structure')
  /* @project-documents-strip-start */
  if (isProjectDocumentsEnabled()) types.push('documents')
  /* @project-documents-strip-end */
  return types.filter((type) => !isSessionHiddenCanvasType(type))
}

export function isAvailableCanvasType(value: string): value is CanvasType {
  return (getAvailableCanvasTypes() as readonly string[]).includes(value)
}
