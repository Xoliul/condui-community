/** An empty split board is drawn with only the rail it is on, unless its frame draws the supply. */
import {
  getDefaultPanelBusSectionId,
  hasExplicitPanelBusSections,
} from '@/lib/panel/panelBusSections'
import { findPanelById } from '@/lib/panel/panelTree'
import { getPanelBusFeedItems } from '@/lib/panel/panelBusFeedDrop'
import type { Panel } from '@/types/schema'

/** The panel as the frame draws it. The stored board keeps both sections. */
export function getDrawnSplitBoard(panel: Panel, drawsSupplyAssembly: boolean | undefined): Panel {
  if (drawsSupplyAssembly || (panel.busSections?.length ?? 0) < 2) return panel
  const sectionId = getDefaultPanelBusSectionId(panel)
  if (!sectionId || getPanelBusFeedItems(panel).length) return panel
  return {
    ...panel,
    busSections: panel.busSections!.filter((section) => section.id === sectionId),
    primaryBusSectionId: sectionId,
  }
}

/**
 * True for the drawn form of {@link getDrawnSplitBoard}: one rail with its own feed stub. A stored
 * one-section board has no default rail.
 */
export function drawsSingleSplitRail(panel: Panel): boolean {
  return panel.busSections?.length === 1 && getDefaultPanelBusSectionId(panel) !== undefined
}

/** The panel a frame's wires are derived from: the drawn single-rail form when it has one. */
export function findDrawnPanel(
  panels: Panel[],
  panelNode: { domainId?: string; domainRef?: unknown },
): Panel | undefined {
  const stored = findPanelById(panels, panelNode.domainId)
  const drawn = panelNode.domainRef as Panel | undefined
  return stored && drawn && drawsSingleSplitRail(drawn) ? drawn : stored ?? undefined
}

/** Split sections drawn as separate rails, as opposed to the one-rail form. */
export function drawsSeparateSplitRails(panel: Panel): boolean {
  return hasExplicitPanelBusSections(panel) && !drawsSingleSplitRail(panel)
}
