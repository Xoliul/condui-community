import type { LayoutNode } from '@/lib/layout/layoutTree'
import { supplyLinkId } from '@/lib/eendraad/oneWireLinkInvocations'
import type { Point2 } from '@/types/schema'

/**
 * Where the Link tool can start or end a drag, in the frame's own coordinates. A symbol is a point
 * with a radius; a line (the main bus, the supply and grid wires) is a segment that a drop hits
 * within `radius` of it. A line never beats a symbol under the cursor.
 */
export interface LinkSpot {
  id: string
  point: Point2
  radius: number
  /** Present for line-shaped spots: the centre line of the wire or bus. */
  segment?: { from: Point2; to: Point2 }
}

/** Pad around a line spot, like the wire hit zones. */
const LINE_PAD = 10

const SUPPLY_LINE_HIT_TYPES = new Set(['supplyWire', 'supplyChangeoverGridWire', 'supplyConverterGridWire'])

function distanceToSegment(point: Point2, from: Point2, to: Point2): number {
  const dx = to.x - from.x
  const dy = to.y - from.y
  const lengthSquared = dx * dx + dy * dy
  const t = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((point.x - from.x) * dx + (point.y - from.y) * dy) / lengthSquared))
  return Math.hypot(point.x - (from.x + t * dx), point.y - (from.y + t * dy))
}

/** Distance from a point to a spot's shape: to its centre for a symbol, to its line for a wire. */
export function distanceToLinkSpot(spot: LinkSpot, point: Point2): number {
  return spot.segment ? distanceToSegment(point, spot.segment.from, spot.segment.to) : Math.hypot(spot.point.x - point.x, spot.point.y - point.y)
}

/**
 * The spot under a point, or null. Symbol spots win over line spots; among the same kind the nearest wins.
 */
export function findLinkSpotAt(spots: readonly LinkSpot[], point: Point2, exclude?: string): { id: string; distance: number; line: boolean } | null {
  let best: { id: string; distance: number; line: boolean } | null = null
  for (const spot of spots) {
    if (spot.id === exclude) continue
    const distance = distanceToLinkSpot(spot, point)
    if (distance > spot.radius) continue
    const line = !!spot.segment
    if (!best || (best.line && !line) || (best.line === line && distance < best.distance)) best = { id: spot.id, distance, line }
  }
  return best
}

/** The centre line of a wire's bounds, along its long side. */
function segmentOfBounds(bounds: LayoutNode['bounds']): { from: Point2; to: Point2 } {
  const centerX = bounds.x + bounds.width / 2
  const centerY = bounds.y + bounds.height / 2
  return bounds.width >= bounds.height
    ? { from: { x: bounds.x, y: centerY }, to: { x: bounds.x + bounds.width, y: centerY } }
    : { from: { x: centerX, y: bounds.y }, to: { x: centerX, y: bounds.y + bounds.height } }
}

/** A line spot of the supply on `panelId`: the main bus, or a supply or grid wire. */
function lineSupplySpot(node: LayoutNode, panelId: string): LinkSpot | null {
  const isBus = node.visual?.type === 'busBar' || (node.type === 'busBar' && node.hitZone?.type === 'mainBus')
  const isSupplyWire = node.type === 'wire' && !!node.hitZone?.type && SUPPLY_LINE_HIT_TYPES.has(node.hitZone.type)
  if (!isBus && !isSupplyWire) return null
  if (isSupplyWire && node.hitZone?.supplyPanelId && node.hitZone.supplyPanelId !== panelId) return null
  if (node.bounds.width <= 0 || node.bounds.height <= 0) return null
  const segment = segmentOfBounds(node.bounds)
  const point = { x: (segment.from.x + segment.to.x) / 2, y: (segment.from.y + segment.to.y) / 2 }
  const half = Math.min(node.bounds.width, node.bounds.height) / 2
  return { id: supplyLinkId(panelId), point, radius: Math.max(LINE_PAD, half), segment }
}

/**
 * Link spots of one frame, read from its layout tree: endpoints and devices by their domain id, and
 * the supply as `supply:<panelId>` (the drop target for a second source): the supply symbol, the
 * main bus and the board's supply and grid wires all resolve to it. The supply is found the same way
 * in its own frame and inside its board.
 */
export function collectLinkSpots(node: LayoutNode, into: LinkSpot[] = [], panelId?: string): LinkSpot[] {
  const point = node.connectionAnchor ?? { x: node.bounds.x, y: node.bounds.y }
  const radius = Math.max(node.bounds.width, node.bounds.height, 16) / 2 + 4
  const ownPanelId = node.type === 'panel' && node.domainId ? node.domainId : panelId
  if ((node.type === 'endpoint' || node.type === 'trunkDevice') && node.domainId) into.push({ id: node.domainId, point, radius })
  if (node.type === 'supply' && node.hitZone?.supplyPanelId) into.push({ id: supplyLinkId(node.hitZone.supplyPanelId), point, radius })
  if (ownPanelId) {
    const line = lineSupplySpot(node, ownPanelId)
    if (line) into.push(line)
  }
  for (const child of node.children) collectLinkSpots(child, into, ownPanelId)
  return into
}
