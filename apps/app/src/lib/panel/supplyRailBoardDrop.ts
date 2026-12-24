/**
 * The one rule for a distribution panel dropped on a grid or backup rail of a supply, in its own
 * frame or drawn inside its board: it makes a new main board fed by that rail. The main bus of a
 * board that does not draw the supply is not such a rail.
 */
import type { DropTarget } from '@/lib/layout/findDropTarget'
import type { LayoutNode, LayoutTree } from '@/lib/layout/layoutTree'
import { isSupplyDrawingDiagram } from '@/lib/layout/supplyFrameDetachment'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import type { Point } from '@/types/ui'

const PANEL_SYMBOL_ID = 'panel_distribution'

/** The bars are only about 20 px wide: the zone reaches beside them, above them and down over the stub. */
const SIDE_REACH = 20
const REACH_ABOVE = 20
/** Covers the stub and feed marker; a device drawn inside that reach keeps its own area. */
const REACH_BELOW = 45
const DEVICE_NODE_TYPES = new Set(['trunkDevice', 'ground', 'supply'])

export interface SupplyRail {
  /** The board that owns the supply. */
  panelId: string
  diagramId: string
  /** Absent on an unsplit supply, which has one rail. */
  busSectionId?: string
  /** The rail's first layout node. */
  nodeId: string
  x: number
  y: number
  width: number
  height: number
}

/** The rails of the frames that draw a supply, per frame from left to right. */
export function listSupplyRails(
  project: ProjectWithOptionalV2Electrical,
  tree: LayoutTree,
): SupplyRail[] {
  return tree.panels.flatMap((frame) => {
    const { diagramId, domainId: panelId } = frame
    if (!panelId || !diagramId || !isSupplyDrawingDiagram(project, panelId, diagramId)) return []
    const segments = frame.children
      .filter((node) => node.type === 'busBar')
      .flatMap((bus) => bus.children)
      .filter((node: LayoutNode) => node.id.startsWith('main-bus-segment-'))
      .sort((left, right) => left.bounds.x - right.bounds.x)
    const rails: SupplyRail[] = []
    for (const { id: nodeId, bounds, hitZone } of segments) {
      const busSectionId = hitZone?.busSectionId
      const previous = rails.at(-1)
      if (previous && previous.busSectionId === busSectionId) {
        previous.width = bounds.x + bounds.width - previous.x
      } else {
        rails.push({ panelId, diagramId, ...(busSectionId ? { busSectionId } : {}), nodeId, ...bounds })
      }
    }
    return rails
  })
}

function isOnDevice(node: LayoutNode, position: Point): boolean {
  const { x, y, width, height } = node.bounds
  return (DEVICE_NODE_TYPES.has(node.type) &&
      position.x >= x && position.x <= x + width && position.y >= y && position.y <= y + height) ||
    node.children.some((child) => isOnDevice(child, position))
}

/** Whether a drop of this symbol on this target makes a main board on a supply rail. */
export function isSupplyRailBoardDrop(
  project: ProjectWithOptionalV2Electrical,
  symbolId: string,
  target: DropTarget,
): boolean {
  // Without a diagram the target names the board itself, so the panel goes inside it.
  return symbolId === PANEL_SYMBOL_ID && target.type === 'mainBus' && !!target.diagramId &&
    isSupplyDrawingDiagram(project, target.panelId, target.diagramId)
}

/**
 * The drop target of the supply rail under the pointer, or null to keep the hit-tested target.
 * The risers and markers under a rail compete in hit testing, so the raw type is not trusted.
 */
export function resolveSupplyRailBoardDrop(
  project: ProjectWithOptionalV2Electrical | null | undefined,
  tree: LayoutTree | null | undefined,
  symbolId: string,
  target: DropTarget,
  position: Point,
): DropTarget | null {
  if (symbolId !== PANEL_SYMBOL_ID || !project || !tree) return null
  const rails = listSupplyRails(project, tree).filter((rail) => rail.diagramId === target.diagramId)
  const rail = rails.find((candidate, index) => {
    const end = candidate.x + candidate.width
    const previous = rails[index - 1]
    const next = rails[index + 1]
    const left = Math.max(
      candidate.x - SIDE_REACH,
      previous ? (previous.x + previous.width + candidate.x) / 2 : -Infinity,
    )
    const right = Math.min(end + SIDE_REACH, next ? (end + next.x) / 2 : Infinity)
    return position.x >= left && position.x <= right &&
      position.y >= candidate.y - REACH_ABOVE &&
      position.y <= candidate.y + candidate.height + REACH_BELOW
  })
  if (!rail) return null
  // Below the bar a real circuit (a converter backup line) keeps its own drop.
  if (position.y > rail.y + rail.height &&
    (target.circuitId || target.protectionId || target.endpointId ||
      tree.panels.some((frame) => frame.diagramId === rail.diagramId && isOnDevice(frame, position))))
    return null
  return {
    type: 'mainBus',
    panelId: rail.panelId,
    diagramId: rail.diagramId,
    mainBusInsertIndex: 0,
    ...(rail.busSectionId ? { busSectionId: rail.busSectionId } : {}),
  }
}

/** One hint per supply rail; a split rail is already a hit zone, the unsplit one is not. */
export function withSupplyRailBoardHints<T extends { nodeId: string }>(
  project: ProjectWithOptionalV2Electrical,
  symbolId: string,
  tree: LayoutTree,
  hints: T[],
) {
  if (symbolId !== PANEL_SYMBOL_ID) return hints
  const hinted = new Set(hints.map((hint) => hint.nodeId))
  return [
    ...hints,
    ...listSupplyRails(project, tree)
      .filter((rail) => !hinted.has(rail.nodeId))
      .map((rail) => ({
        nodeId: rail.nodeId,
        x: rail.x + rail.width / 2,
        y: rail.y + rail.height / 2,
        targetType: 'mainBus' as const,
        match: { panelId: rail.panelId, mainBusInsertIndex: 0 },
      })),
  ]
}
