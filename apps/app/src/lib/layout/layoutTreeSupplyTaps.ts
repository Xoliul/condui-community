import type { ProtectionDevice } from '@/types/schema'
import type { BottomUpPanelLayout } from './bottomUpLayout'
import type { DropTarget } from './findDropTarget'
import type { LayoutNode, LayoutTree } from './layoutTree'
import {
  mirrorInlineSplitBusLayoutNodesHorizontally,
  mirrorLayoutNodeHorizontally,
  mirrorSupplyAssemblyLayoutNodesHorizontally,
} from './layoutTreeOrientation'

/**
 * Marks the main-bus children that are supply taps with the y of the grid lane they leave from.
 * Taps are laid out against that lane, so wire derivation treats it as their "main bus".
 */
export function markSupplyTapNodes(panelLayout: BottomUpPanelLayout, nodes: LayoutNode[]): void {
  const placements = panelLayout.supplyTaps
  if (!placements || placements.length === 0) return
  for (const node of nodes) {
    if (node.type !== 'rcd' && node.type !== 'mcb') continue
    const protectionId = (node.domainRef as ProtectionDevice | undefined)?.id
    const placement = placements.find(
      (candidate) =>
        (protectionId != null && candidate.protectionId === protectionId) ||
        (node.circuitIdForWires != null && candidate.circuitIds.includes(node.circuitIdForWires)) ||
        candidate.id === node.domainId
    )
    if (placement) node.supplyTapLaneY = placement.laneY
  }
}

/**
 * Items of the taps on the supply wire's row that are drawn farther from the supply than `cursor`.
 * A device dropped there goes upstream of them, so they must follow it (`retargetTapsAheadOfDevice`).
 */
export function getSupplyTapsAheadOf(panelNode: LayoutNode, cursor: { x: number; y: number }): string[] {
  const supplyX = panelNode.children.find((child) => child.type === 'supply')?.bounds.x
  if (supplyX == null || cursor.x === supplyX) return []
  const side = Math.sign(cursor.x - supplyX)
  const ids: string[] = []
  const visit = (node: LayoutNode) => {
    if (node.supplyTapLaneY != null && Math.abs(node.supplyTapLaneY - cursor.y) < 20) {
      const dx = node.bounds.x - supplyX
      const id = (node.domainRef as ProtectionDevice | undefined)?.id ?? node.circuitIdForWires
      if (id && Math.sign(dx) === side && Math.abs(dx) > Math.abs(cursor.x - supplyX)) ids.push(id)
    }
    node.children.forEach(visit)
  }
  visit(panelNode)
  return ids
}

/** A drop on the supply wire knows which supply taps lie downstream of it. */
export function withSupplyTapsAhead(tree: LayoutTree, position: { x: number; y: number }, target: DropTarget): DropTarget {
  if (target.type !== 'supplyWire' || !target.panelId) return target
  const panelNode = tree.panels.find((node) => node.domainId === target.panelId && node.diagramId === target.diagramId)
  const ahead = panelNode ? getSupplyTapsAheadOf(panelNode, position) : []
  return ahead.length ? { ...target, supplyTapsAhead: ahead } : target
}

export function isSupplyTapNode(node: LayoutNode): boolean {
  return node.supplyTapLaneY != null
}

/**
 * Mirrors a frame's supply drawing: the whole node tree of a detached supply frame, or only what
 * belongs to the supply of a board frame. Taps are branch circuits like a board's, so their
 * endpoint branches keep pointing right: each tap is then reflected back around its own riser,
 * which leaves it moved along with the supply but not flipped.
 */
export function mirrorSupplyDrawingNodes(
  panelNode: LayoutNode,
  axisX: number,
  panelLayout: Pick<BottomUpPanelLayout, 'inlineEmptySplitRails'>,
  wholeFrame: boolean
): void {
  if (wholeFrame) mirrorLayoutNodeHorizontally(panelNode, axisX)
  else {
    mirrorSupplyAssemblyLayoutNodesHorizontally(panelNode, axisX)
    if (panelLayout.inlineEmptySplitRails) {
      mirrorInlineSplitBusLayoutNodesHorizontally(panelNode, axisX)
      panelNode.horizontalMirrorInlineSplitBus = true
    }
  }
  const reflectTaps = (node: LayoutNode) => {
    if (isSupplyTapNode(node)) mirrorLayoutNodeHorizontally(node, node.bounds.x)
    else node.children.forEach(reflectTaps)
  }
  reflectTaps(panelNode)
}
