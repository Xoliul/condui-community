import { Line } from 'react-konva'
import type { LayoutTree } from '@/lib/layout/layoutTree'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import { isSupplyRailBoardDrop, listSupplyRails } from '@/lib/panel/supplyRailBoardDrop'
import type { ProjectV2 } from '@/types/projectV2'
import { DRAG_PREVIEW_HIGHLIGHT_WIDTH } from './canvasSymbols'

/** Marks the rail that will feed the dropped board; the board itself is previewed beside the others. */
export function SupplyRailDropHighlight({ project, layoutTree, symbolId, dropTarget }: {
  project: ProjectV2 | null
  layoutTree: LayoutTree | null
  symbolId: string | undefined
  dropTarget: DropTarget | null
}) {
  if (!project || !layoutTree || !symbolId || !dropTarget ||
    !isSupplyRailBoardDrop(project, symbolId, dropTarget)) return null
  const rail = listSupplyRails(project, layoutTree).find((candidate) =>
    candidate.diagramId === dropTarget.diagramId && candidate.busSectionId === dropTarget.busSectionId)
  if (!rail) return null
  const y = rail.y + rail.height / 2
  return (
    <Line
      name="supply-rail-drop-highlight"
      points={[rail.x, y, rail.x + rail.width, y]}
      stroke="#0284c7"
      strokeWidth={Math.max(DRAG_PREVIEW_HIGHLIGHT_WIDTH, rail.height + 4)}
      lineCap="round"
      listening={false}
    />
  )
}
