/** Which busbars light up for a selected bus section, on boards and in the supply frame. */
import { isSupplyDiagramId } from '@/lib/layout/supplyFrameRole'
import type { BusSectionRef } from '@/types/busSectionLink'
import type { WireSegment } from '@/types/schema'
import type { Selection } from '@/types/ui'

/** Which drawing a selection was made in; undefined is the board's own frame. */
export function selectionSurfaceOf(diagramId: string | null | undefined): 'supply' | undefined {
  return isSupplyDiagramId(diagramId) ? 'supply' : undefined
}

/** The `surface` of a bus-section selection made on the given diagram. */
export function busSectionSurface(diagramId: string | null | undefined): { surface?: 'supply' } {
  const surface = selectionSurfaceOf(diagramId)
  return surface ? { surface } : {}
}

/**
 * A board's bus lights itself and the rail that feeds it. A rail picked in the supply frame lights
 * itself and every main-board bus on that feed. The owner's bus and rail share their ids, so the
 * selection's `surface` tells them apart.
 */
export function isBusSectionHighlighted(
  segment: WireSegment,
  selected: Selection['busSectionMetadata']
): boolean {
  if (!selected || segment.type !== 'mainBus' || !segment.busSectionId) return false
  const isSelected = (ref: BusSectionRef) =>
    ref.panelId === selected.panelId && ref.busSectionId === selected.busSectionId
  const own = isSelected({ panelId: segment.panelId, busSectionId: segment.busSectionId })
  const isRail = isSupplyDiagramId(segment.diagramId)
  if (selected.surface === 'supply') {
    return isRail ? own : Boolean(segment.feedRail && isSelected(segment.feedRail))
  }
  return isRail ? Boolean(segment.fedBusSections?.some(isSelected)) : own
}
