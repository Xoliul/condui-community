/** The frame a bus-section selection is shown in, when its board also has a supply frame. */
import type { Selection } from '@/types/ui'
import type { LayoutTree } from './layoutTree'
import { getSupplyDiagramId } from './supplyFrameRole'

export function busSectionFrameDiagramId(
  tree: LayoutTree,
  selected: Selection['busSectionMetadata']
): string | undefined {
  if (!selected) return undefined
  const supplyDiagramId = getSupplyDiagramId(selected.panelId)
  if (!tree.panels.some((frame) => frame.diagramId === supplyDiagramId)) return undefined
  if (selected.surface === 'supply') return supplyDiagramId
  return tree.panels.find(
    (frame) => frame.domainId === selected.panelId && frame.diagramId !== supplyDiagramId
  )?.diagramId
}
