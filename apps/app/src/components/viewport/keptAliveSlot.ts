import { getViewportPanelZones } from '@/components/layout/viewportGeometry'
import type { ViewportLayout } from '@/types/ui'

/**
 * The one-wire slot that stays mounted, hidden, while another panel is maximized.
 * Building that canvas again takes most of a second on a large project.
 * `mountedIndex` is where it was on screen before maximizing, so a layout that
 * opens maximized does not build a canvas nobody has seen yet.
 */
export function getKeptAliveZone(layout: ViewportLayout, mountedIndex: number | null) {
  const { focusReturnLayout, focusedPanelIndex } = layout
  if (!focusReturnLayout || focusedPanelIndex == null || mountedIndex == null) return null
  if (mountedIndex === focusedPanelIndex || layout.panels[0]?.canvas === 'eendraad') return null
  const zone = getViewportPanelZones(focusReturnLayout).find((z) => z.panelIndex === mountedIndex)
  return zone?.type === 'eendraad' ? zone : null
}
