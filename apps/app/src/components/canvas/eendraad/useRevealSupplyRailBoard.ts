import { useCallback, useEffect, useRef } from 'react'
import type { RefObject } from 'react'
import type { EntityRef } from '@/lib/commands/project'
import { getPanRevealingBounds } from '@/lib/canvas/viewportAnchor'
import type { BottomUpLayoutResult } from '@/lib/layout/bottomUpLayout'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import { isSupplyRailBoardDrop } from '@/lib/panel/supplyRailBoardDrop'
import type { ProjectV2 } from '@/types/projectV2'
import type { CanvasSize, Point } from '@/types/ui'

/**
 * A board dropped on a supply rail is drawn beside the other boards, often outside the view.
 * Pans just far enough to show it once its layout exists, so the drop never seems to do nothing.
 */
export function useRevealSupplyRailBoard(
  layout: BottomUpLayoutResult | null,
  viewRef: RefObject<{ pan: Point; zoom: number }>,
  viewport: CanvasSize,
  setView: (view: { pan: Point }) => void
) {
  const pendingPanelId = useRef<string | null>(null)

  useEffect(() => {
    const panelId = pendingPanelId.current
    const board = panelId && layout?.panels.find((candidate) => candidate.panel.id === panelId)
    if (!board || viewport.width <= 0 || viewport.height <= 0) return
    pendingPanelId.current = null
    const { pan } = viewRef.current
    const next = getPanRevealingBounds(viewRef.current, viewport, board.frame)
    if (next.x !== pan.x || next.y !== pan.y) setView({ pan: next })
  }, [layout, setView, viewRef, viewport])

  /** `project` is the one the drop was made on: the new board can move the supply to its own frame. */
  return useCallback((project: ProjectV2, symbolId: string, target: DropTarget, created: EntityRef[]) => {
    if (!isSupplyRailBoardDrop(project, symbolId, target)) return
    pendingPanelId.current = created.find((ref) => ref.kind === 'panel')?.id ?? null
  }, [])
}
