import type { SupplyTapAnchor } from '@/types/supplySources'
import type { Point } from '@/types/ui'
import type { BranchDropIntent } from './branchDropInteraction'
import type { DropTarget } from './findDropTarget'

/** Distance from the grid wire to the tap handle (the middle of the tap zone), in layout units. */
export const SUPPLY_TAP_HANDLE_RISE = 25
/** Distance from the grid wire to the centre of the previewed tap chunk. */
export const SUPPLY_TAP_PREVIEW_RISE = 46
/**
 * The tap zone sits directly on top of the supply wire's drop zone (10 units either side of the
 * wire, see `pushLaneSegment` in layoutTreeMainBus.ts). Device and riser drop zones trim it
 * sideways (`clearOfHitBoxes`), so it fills the stretch between them. On the wire or a device is in
 * series, the zone above starts a tap. Fixed layout units: drawn exactly as it triggers.
 */
const TAP_ZONE_START = 10
const TAP_ZONE_HEIGHT = 30

/** A spot on the grid wire where the layout draws a tap with this anchor. */
export interface SupplyTapSlot {
  id: string
  anchor: SupplyTapAnchor
  x: number
}

/**
 * One horizontal stretch of grid wire in a supply frame, past the grid operator's cabinet. While
 * dragging above it the tap preview follows the cursor freely; a drop locks to the nearest slot.
 */
export interface SupplyTapLane {
  diagramId: string
  ownerPanelId: string
  y: number
  left: number
  right: number
  slots: SupplyTapSlot[]
  /** A square beside the inverter's vertical leg: where the wire it branches from stands. */
  legX?: number
}

/** Clear space between the leg wire's own drop zone and the branch square. */
const LEG_ZONE_GAP = 14
/** Between the bare leg's square and the zone over the grid wire below it. */
const BARE_LEG_GAP = 4

/**
 * A square beside the inverter's vertical leg, above each protection on it: a drop there branches
 * a tap off the leg between that protection and the inverter. A drop on the wire stays in series.
 */
export function getSupplyTapLegLanes(input: {
  diagramId: string
  ownerPanelId: string
  /** The leg protections as drawn, in the frame's scene coordinates. */
  devices: readonly { id: string; x: number; y: number }[]
  /** An inverter leg with no device on it: its x and the grid wire it runs down to. */
  bare?: { x: number; gridY: number }
  /** Side of the leg the taps stand on: toward the grid supply. */
  side: 1 | -1
}): SupplyTapLane[] {
  // The bare leg's square sits just above the one over the grid wire.
  const spots = input.devices.map(({ id, x, y }) => ({
    key: id,
    x,
    y: y - TAP_ZONE_START,
    anchor: { leg: 'converter-input', afterTrunkDeviceId: id } as SupplyTapAnchor,
  }))
  if (input.bare)
    spots.push({
      key: 'leg',
      x: input.bare.x,
      y: input.bare.gridY - TAP_ZONE_HEIGHT - BARE_LEG_GAP,
      anchor: { leg: 'converter-input', onLeg: true },
    })
  return spots.map(({ key, x, y, anchor }) => {
    const near = x + input.side * LEG_ZONE_GAP
    const far = near + input.side * TAP_ZONE_HEIGHT
    const left = Math.min(near, far)
    return {
      diagramId: input.diagramId,
      ownerPanelId: input.ownerPanelId,
      y,
      left,
      right: left + TAP_ZONE_HEIGHT,
      legX: x,
      slots: [{
        id: `${input.diagramId}/supply-tap/converter-input/${key}`,
        anchor,
        x: left + TAP_ZONE_HEIGHT / 2,
      }],
    }
  })
}

/** The tap a cursor above a lane starts: drawn at the cursor, dropped at the nearest slot. */
const legPreviewY = (lane: SupplyTapLane) => lane.y - TAP_ZONE_START - TAP_ZONE_HEIGHT / 2

export function getSupplyTapLaneIntent(lane: SupplyTapLane, x: number): BranchDropIntent | null {
  const wireX = Math.min(lane.right, Math.max(lane.left, x))
  let slot: SupplyTapSlot | null = null
  for (const candidate of lane.slots)
    if (!slot || Math.abs(candidate.x - wireX) < Math.abs(slot.x - wireX)) slot = candidate
  if (!slot) return null
  const target: DropTarget = {
    type: null,
    panelId: lane.ownerPanelId,
    diagramId: lane.diagramId,
    supplyTapAnchor: slot.anchor,
  }
  return {
    id: slot.id,
    kind: 'branch',
    target,
    // Beside the inverter leg the tap goes out sideways, at the height of its square; elsewhere it
    // rises from the wire.
    point:
      lane.legX == null
        ? { x: wireX, y: lane.y - SUPPLY_TAP_HANDLE_RISE }
        : { x: (lane.left + lane.right) / 2, y: legPreviewY(lane) },
    wirePoint: lane.legX == null ? { x: wireX, y: lane.y } : { x: lane.legX, y: legPreviewY(lane) },
    lockPoint: lane.legX == null ? { x: slot.x, y: lane.y } : { x: lane.legX, y: legPreviewY(lane) },
    direction: 1,
    radiusPx: 0,
  }
}

/** The rectangle above the wire where a drop starts a tap, in layout units. */
export function getSupplyTapLaneZone(lane: SupplyTapLane): { left: number; right: number; top: number; bottom: number } {
  return {
    left: lane.left,
    right: lane.right,
    top: lane.y - TAP_ZONE_START - TAP_ZONE_HEIGHT,
    bottom: lane.y - TAP_ZONE_START,
  }
}

/** The lane whose tap zone is under the cursor, if any. */
export function resolveSupplyTapLane(
  lanes: readonly SupplyTapLane[], position: Point,
): BranchDropIntent | null {
  for (const lane of lanes) {
    const zone = getSupplyTapLaneZone(lane)
    if (position.x < zone.left || position.x > zone.right || position.y < zone.top || position.y > zone.bottom) continue
    return getSupplyTapLaneIntent(lane, position.x)
  }
  return null
}
