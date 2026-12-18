import type Konva from 'konva'

/** Use the live hit graph and handlers, so inactive layers never advertise selection. */
export function hasCanvasPrimaryAction(node: Konva.Node, stage: Konva.Stage): boolean {
  // This surface consumes clicks for floor-plan tools; it is not selectable content.
  if (node.name() === 'floor-plan-hit-area') return false
  let current: Konva.Node | null = node
  while (current && current !== stage && current.getClassName() !== 'Layer') {
    if (!current.isListening()) return false
    if (current.draggable()) return true
    if (
      ['click', 'tap', 'mousedown', 'pointerdown'].some((event) =>
        current?.eventListeners[event]?.some((listener) => listener.name === 'react-konva-event')
      )
    )
      return true
    current = current.getParent()
  }
  return false
}

/** Konva node name for content that only moves when dragged, such as a group selection frame. */
export const CANVAS_MOVE_TARGET_NAME = 'canvas-move-target'

/** True when the hovered node sits inside a listening move target. */
export function isCanvasMoveTarget(node: Konva.Node, stage: Konva.Stage): boolean {
  let current: Konva.Node | null = node
  while (current && current !== stage && current.getClassName() !== 'Layer') {
    if (!current.isListening()) return false
    if (current.hasName(CANVAS_MOVE_TARGET_NAME)) return true
    current = current.getParent()
  }
  return false
}

/** What the node under the pointer contributes to the canvas cursor. */
export function hoveredNodeCursorInputs(node: Konva.Node | null, stage: Konva.Stage) {
  return {
    moveTarget: !!node && isCanvasMoveTarget(node, stage),
    primaryAction: !!node && hasCanvasPrimaryAction(node, stage),
    emptyBackground: !node || node === stage,
  }
}

export function resolveCanvasCursor({
  panning,
  toolCursor,
  moveTarget = false,
  primaryAction,
  emptyBackground,
  leftDragPansCanvas,
  shiftKey = false,
  primaryClickTool = false,
}: {
  panning: boolean
  toolCursor?: string
  moveTarget?: boolean
  primaryAction: boolean
  emptyBackground: boolean
  leftDragPansCanvas: boolean
  shiftKey?: boolean
  primaryClickTool?: boolean
}): string {
  if (panning) return 'grabbing'
  if (toolCursor) return toolCursor
  if (primaryClickTool) return 'default'
  if (moveTarget) return 'move'
  if (primaryAction) return 'pointer'
  if (emptyBackground && leftDragPansCanvas && !shiftKey) return 'all-scroll'
  return 'default'
}
