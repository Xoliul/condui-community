/**
 * The drawn clamp coils of a one-wire diagram and the thin lead from each meter to its coil.
 * Derived after the cables; neither is an electrical wire.
 */
import type { ClampCable, ClampConductor } from '@/types/energyMeter'
import type { Panel, Point2, WireSegment } from '@/types/schema'
import { collectClampMeters, describeClampTarget, getClampTargets } from '@/lib/eendraad/clampMeterTargets'
import { CLAMP_COIL_RADIUS, resolveClampTarget, type CoilPlacement } from '@/lib/eendraad/clampTarget'
import { isWireLabelVisibleForSegment } from '@/lib/wireLabelVisibility'
import { formatWireLabel, getWireLabelOrientationForSegment } from '@/lib/wireTextLabel'
import { getWireInsets } from './wireInsets'
import { symbolTextRects } from './clampSceneText'
import { verticalLabelInterval, verticalRouteIconInterval } from './enclosureSeparatorGeometry'
import type { LayoutNode } from './layoutTree'
import { routeFreeLink, type FreeRoute, type RouteLine, type RoutePort, type RouteRect } from './oneWireFreeRouting'

export { CLAMP_COIL_RADIUS }
export const DEFAULT_CLAMP_CABLE: ClampCable = { kind: 'SVV', conductors: 2, sectionMm2: 0.5 }

/** Coils on no cable hang on branches off a stem beside the meter: stem offset, branch length, pitch. */
const PARKED_STEM = 10
const PARKED_BRANCH = 28
/** At least the coil handle's diameter, so each coil can be picked. */
const PARKED_PITCH = 16
/** How far a lead runs straight out of a coil before it may turn, with the router's obstacle padding. */
const PORT_EXIT = 13
/** Half the width of that straight run, including the router's obstacle padding. */
const PORT_EXIT_HALF_WIDTH = 4

export interface ClampLink {
  meterId: string
  meterKind: 'endpoint' | 'trunkDevice'
  panelId: string
  /** False while the coil measures nothing yet. */
  attached: boolean
  /** Which of the meter's coils. */
  coilIndex: number
  coil: CoilPlacement
  points: Point2[]
  /** No clear path to the coil: the lead is a plain elbow. */
  fallback: boolean
  label?: string
  /** The conductor the coil measures, written beside it. */
  conductor?: ClampConductor
  /** The lead is not drawn: arrows and circuit names stand in for it, and it shows dashed when picked. */
  leadsHidden: boolean
  /** The circuit the meter sits on, named at the coil when the lead is not drawn. */
  meterName?: string
  /** The circuit the coil is on, named at the meter when the lead is not drawn. */
  targetName?: string
  /** The coil is on a supply feed, which has no circuit name. */
  targetSupply?: boolean
}

export interface ClampLinkScene {
  panelId: string
  meterPoint: Point2
  bounds: RouteRect
  obstacles: RouteRect[]
  lines: RouteLine[]
  /** Areas a lead may pass under, hidden there (domotica modules). */
  covers: RouteRect[]
}

const SYMBOL_NODES = new Set(['mcb', 'rcd', 'endpoint', 'trunkDevice', 'supply', 'ground'])

function symbolRect(node: LayoutNode): RouteRect {
  const { x, y, width, height } = node.bounds
  return { x: x - width / 2, y: y - height / 2, width, height }
}

function labelRect(node: LayoutNode): RouteRect | null {
  const visual = node.visual?.type === 'label' ? node.visual : undefined
  if (!visual?.text) return null
  const width = Math.min(node.bounds.width, visual.text.length * 6.5 + 6)
  const left = visual.align === 'left' ? 0 : visual.align === 'right' ? width : width / 2
  return { x: node.bounds.x - left, y: node.bounds.y - 8, width, height: 16 }
}

const coilRect = ({ point, axis }: CoilPlacement): RouteRect => {
  const halfWidth = axis === 'vertical' ? CLAMP_COIL_RADIUS.across : CLAMP_COIL_RADIUS.along
  const halfHeight = axis === 'vertical' ? CLAMP_COIL_RADIUS.along : CLAMP_COIL_RADIUS.across
  return { x: point.x - halfWidth, y: point.y - halfHeight, width: halfWidth * 2, height: halfHeight * 2 }
}

/** The two ends of the ellipse, either of which the lead may join. */
function coilPorts({ point, axis }: CoilPlacement): RoutePort[] {
  const reach = CLAMP_COIL_RADIUS.across
  return axis === 'vertical'
    ? [
        { point: { x: point.x - reach, y: point.y }, direction: 'left' },
        { point: { x: point.x + reach, y: point.y }, direction: 'right' },
      ]
    : [
        { point: { x: point.x, y: point.y - reach }, direction: 'up' },
        { point: { x: point.x, y: point.y + reach }, direction: 'down' },
      ]
}

/** The sides of the meter that no cable occupies, at the wire insets of an energy meter. */
function meterPorts(node: LayoutNode, lines: readonly RouteLine[]): RoutePort[] {
  const { x, y } = node.bounds
  const inset = getWireInsets(node.type, 'energy_meter')
  const ports: RoutePort[] = [
    { point: { x: x + inset.right, y }, direction: 'right' },
    { point: { x: x - inset.left, y }, direction: 'left' },
    { point: { x, y: y - inset.top }, direction: 'up' },
    { point: { x, y: y + inset.bottom }, direction: 'down' },
  ]
  const free = ports.filter(({ point, direction }) => {
    const horizontal = direction === 'left' || direction === 'right'
    const probe = {
      x: point.x + (direction === 'right' ? 5 : direction === 'left' ? -5 : 0),
      y: point.y + (direction === 'down' ? 5 : direction === 'up' ? -5 : 0),
    }
    return !lines.some(({ start, end }) =>
      horizontal
        ? Math.abs(start.y - end.y) < 1 && Math.abs(start.y - probe.y) < 5 &&
          probe.x > Math.min(start.x, end.x) && probe.x < Math.max(start.x, end.x)
        : Math.abs(start.x - end.x) < 1 && Math.abs(start.x - probe.x) < 5 &&
          probe.y > Math.min(start.y, end.y) && probe.y < Math.max(start.y, end.y)
    )
  })
  return free.length ? free : ports
}

/** Half width of a route icon drawn across its wire. */
const ROUTE_ICON_HALF_WIDTH = 8

/**
 * What is written on and beside a cable: its specification lines (right of a vertical wire, above a
 * horizontal one) and its route icon.
 */
export function wireTextRects(wire: WireSegment): RouteRect[] {
  if (wire.wireBusGroup || wire.type === 'mainBus' || wire.type === 'secondaryBus') return []
  if (getWireLabelOrientationForSegment(wire) === 'vertical') {
    if (wire.startPoint.x !== wire.endPoint.x) return []
    const x = wire.startPoint.x
    const label = verticalLabelInterval(wire, 'Arial')
    const icon = verticalRouteIconInterval(wire)
    return [
      ...(label?.across
        ? [{ x: x + label.across.low, y: label.low, width: label.across.high - label.across.low, height: label.high - label.low }]
        : []),
      ...(icon
        ? [{ x: x - ROUTE_ICON_HALF_WIDTH, y: icon.low, width: ROUTE_ICON_HALF_WIDTH * 2, height: icon.high - icon.low }]
        : []),
    ]
  }
  if (!isWireLabelVisibleForSegment(wire) || wire.cable == null) return []
  const end = wire.wireLabelBaseEndPoint ?? wire.wireLabelEndPoint ?? wire.endPoint
  const length = Math.min(Math.abs(end.x - wire.startPoint.x), formatWireLabel(wire).length * 5.5 + 6)
  if (!(length > 0)) return []
  const midX = (wire.startPoint.x + end.x) / 2
  // Two lines: the specification and its fire class or length.
  return [{ x: midX - length / 2, y: wire.startPoint.y - 22, width: length, height: 22 }]
}

/** What a clamp lead needs from a drawing's layout: where its frame's title block sits. */
export type ClampFrameLayout = {
  diagramId?: string
  panel: { id: string }
  layoutBlocks?: readonly { kind: string; x: number; y: number; width: number; height: number }[]
}

const isBoardDiagram = (diagramId: string | undefined, panelId: string) =>
  diagramId === panelId || diagramId?.startsWith(`${panelId}--`) === true

/** Everything on one board's drawings, including a supply drawn in its own frame. */
function collectBoardScene(
  roots: LayoutNode[],
  panelId: string,
  wires: readonly WireSegment[],
  frames: readonly ClampFrameLayout[]
) {
  const own = roots.filter((root) => isBoardDiagram(root.diagramId, panelId))
  const nodes: LayoutNode[] = []
  const diagramOf = new Map<LayoutNode, string>()
  const textRects: RouteRect[] = []
  const visit = (node: LayoutNode, diagramId: string, inSupply: boolean) => {
    nodes.push(node)
    diagramOf.set(node, diagramId)
    textRects.push(...symbolTextRects(node, inSupply))
    node.children.forEach((child) => visit(child, diagramId, inSupply || node.type === 'supply'))
  }
  own.forEach((root) => visit(root, root.diagramId!, false))
  const minX = Math.min(...own.map((root) => root.bounds.x))
  const minY = Math.min(...own.map((root) => root.bounds.y))
  const bounds = {
    x: minX,
    y: minY,
    width: Math.max(...own.map((root) => root.bounds.x + root.bounds.width)) - minX,
    height: Math.max(...own.map((root) => root.bounds.y + root.bounds.height)) - minY,
  }
  const covers: RouteRect[] = []
  const obstacles = nodes.flatMap((node) => {
    if (SYMBOL_NODES.has(node.type) && node.visual?.type === 'symbol' && node.visual.opacity !== 0) {
      // A domotica module can span a whole row; a lead may pass under it rather than go far round.
      if (node.visual.symbolId === 'domotica') {
        covers.push(symbolRect(node))
        return []
      }
      return [symbolRect(node)]
    }
    const label = node.type === 'label' ? labelRect(node) : null
    return label ? [label] : []
  })
  obstacles.push(...textRects)
  // The title block in each frame's corner.
  for (const frame of frames) {
    if (!isBoardDiagram(frame.diagramId ?? frame.panel.id, panelId)) continue
    const block = frame.layoutBlocks?.find((entry) => entry.kind === 'info-block')
    if (block) obstacles.push({ x: block.x, y: block.y, width: block.width, height: block.height })
  }
  const ownWires = wires.filter((wire) => wire.panelId === panelId)
  for (const wire of ownWires) obstacles.push(...wireTextRects(wire))
  // A lead never crosses a busbar: it would read as running out of the board.
  const isBus = (wire: WireSegment) => !!wire.wireBusGroup || wire.type === 'mainBus' || wire.type === 'secondaryBus'
  for (const wire of ownWires.filter(isBus)) {
    const x = Math.min(wire.startPoint.x, wire.endPoint.x)
    const y = Math.min(wire.startPoint.y, wire.endPoint.y)
    obstacles.push({ x: x - 1, y: y - 1, width: Math.abs(wire.endPoint.x - wire.startPoint.x) + 2, height: Math.abs(wire.endPoint.y - wire.startPoint.y) + 2 })
  }
  const lines: RouteLine[] = ownWires
    .filter((wire) => !isBus(wire))
    .map((wire) => ({ start: wire.startPoint, end: wire.endPoint }))
  return { nodes, diagramOf, bounds, obstacles, lines, covers }
}

/** The drawn body of the meter, inside its wire insets; the lead leaves from its edge. */
function meterBodyRect(node: LayoutNode): RouteRect {
  const { x, y } = node.bounds
  const inset = getWireInsets(node.type, 'energy_meter')
  return { x: x - inset.left, y: y - inset.top, width: inset.left + inset.right, height: inset.top + inset.bottom }
}

const sameRect = (a: RouteRect, b: RouteRect) =>
  a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height

/** Reach of the area beside a coil, on its feed side, that its lead may not turn into. */
const FEED_SIDE_WIDTH = CLAMP_COIL_RADIUS.across + 20
const FEED_SIDE_DEPTH = 20
/** Clear of the row the lead leaves the coil on, with the router's obstacle padding. */
const FEED_SIDE_GAP = 4

/** The lead leaves a coil on any side but the one its cable is fed from, and does not turn back to it. */
function feedSide({ point, feed }: CoilPlacement): RouteRect[] {
  if (!feed) return []
  const across = { start: -FEED_SIDE_WIDTH, size: FEED_SIDE_WIDTH * 2 }
  const near = feed === 'down' || feed === 'right' ? FEED_SIDE_GAP : -FEED_SIDE_GAP - FEED_SIDE_DEPTH
  return [feed === 'up' || feed === 'down'
    ? { x: point.x + across.start, y: point.y + near, width: across.size, height: FEED_SIDE_DEPTH }
    : { x: point.x + near, y: point.y + across.start, width: FEED_SIDE_DEPTH, height: across.size }]
}

export function routeClampLead(
  scene: ClampLinkScene,
  meterNode: LayoutNode,
  coil: CoilPlacement
): FreeRoute {
  const outline = symbolRect(meterNode)
  // A coil on a short cable sits between, or inside, the outlines of the symbols at its ends:
  // whatever covers the way out of its ports gives way, or the lead could not leave the coil.
  const { point, axis } = coil
  const reach = CLAMP_COIL_RADIUS.across + PORT_EXIT
  const exit = axis === 'vertical'
    ? { x: point.x - reach, y: point.y - PORT_EXIT_HALF_WIDTH, width: reach * 2, height: PORT_EXIT_HALF_WIDTH * 2 }
    : { x: point.x - PORT_EXIT_HALF_WIDTH, y: point.y - reach, width: PORT_EXIT_HALF_WIDTH * 2, height: reach * 2 }
  const overlaps = (rect: RouteRect, box: RouteRect) =>
    rect.x < box.x + box.width && rect.x + rect.width > box.x && rect.y < box.y + box.height && rect.y + rect.height > box.y
  // Likewise the meter's own text, or anything else right at its sides, cannot shut its ports.
  const body = meterBodyRect(meterNode)
  const meterExit = { x: body.x - PORT_EXIT, y: body.y - PORT_EXIT, width: body.width + PORT_EXIT * 2, height: body.height + PORT_EXIT * 2 }
  return routeFreeLink({
    from: meterPorts(meterNode, scene.lines),
    to: coilPorts(coil),
    bounds: scene.bounds,
    obstacles: [
      ...scene.obstacles.filter((rect) => !sameRect(rect, outline) && !overlaps(rect, exit) && !overlaps(rect, meterExit)),
      meterBodyRect(meterNode),
      coilRect(coil),
      ...feedSide(coil),
    ],
    lines: scene.lines,
    avoid: scene.covers,
  })
}

/**
 * A coil on no cable, drawn like a branch: a stem beside the meter on a side no cable uses, with
 * the first coil level with the meter and the next ones stacked above (or right of a stem below).
 */
function parkedLead(meterNode: LayoutNode, lines: readonly RouteLine[], rank: number): { coil: CoilPlacement; points: Point2[] } {
  const ports = meterPorts(meterNode, lines)
  const port = ports.find((entry) => entry.direction === 'right' || entry.direction === 'left') ?? ports[0]!
  const { point, direction } = port
  const reach = CLAMP_COIL_RADIUS.across
  if (direction === 'right' || direction === 'left') {
    const sign = direction === 'right' ? 1 : -1
    const stemX = point.x + sign * PARKED_STEM
    const y = point.y - rank * PARKED_PITCH
    const coilX = stemX + sign * PARKED_BRANCH
    const end = { x: coilX - sign * reach, y }
    return {
      coil: { point: { x: coilX, y }, axis: 'vertical' },
      points: rank === 0 ? [point, end] : [point, { x: stemX, y: point.y }, { x: stemX, y }, end],
    }
  }
  const sign = direction === 'down' ? 1 : -1
  const stemY = point.y + sign * PARKED_STEM
  const x = point.x + rank * PARKED_PITCH
  const coilY = stemY + sign * PARKED_BRANCH
  const end = { x, y: coilY - sign * reach }
  return {
    coil: { point: { x, y: coilY }, axis: 'horizontal' },
    points: rank === 0 ? [point, end] : [point, { x: point.x, y: stemY }, { x, y: stemY }, end],
  }
}

export interface BuiltClampLink extends ClampLink {
  meterNode: LayoutNode
  /** The drawing the meter is in; the link is painted with it, so exports include it. */
  diagramId: string
  scene: ClampLinkScene
}

const NO_LINKS: BuiltClampLink[] = []

export function buildClampLinks(
  roots: LayoutNode[],
  wires: readonly WireSegment[],
  panels: Panel[],
  frames: readonly ClampFrameLayout[] = []
): BuiltClampLink[] {
  const meters = collectClampMeters(panels).sort((a, b) => a.meter.id.localeCompare(b.meter.id))
  if (!meters.length) return NO_LINKS
  const boards = new Map<string, ReturnType<typeof collectBoardScene>>()
  return meters.flatMap(({ meter, kind, panelId, circuitCode }) => {
    let board = boards.get(panelId)
    if (!board) boards.set(panelId, (board = collectBoardScene(roots, panelId, wires, frames)))
    const meterNode = board.nodes.find((node) => node.type === kind && node.domainId === meter.id)
    if (!meterNode) return []
    const props = meter.energyMeterProps ?? {}
    const cable = props.clampCable ?? DEFAULT_CLAMP_CABLE
    const targets = getClampTargets(props)
    const count = props.clampCoils ?? 1
    const described = targets.map((entry) => (entry ? describeClampTarget(panels, entry.anchors) : undefined))
    const meterLines = [...board.lines]
    let parked = 0
    return Array.from({ length: count }, (_, index): BuiltClampLink => {
      const target = targets[index]
        ? resolveClampTarget(targets[index]!, wires, panelId, [...board.obstacles, ...board.covers])
        : null
      const scene: ClampLinkScene = {
        panelId,
        meterPoint: { x: meterNode.bounds.x, y: meterNode.bounds.y },
        bounds: board.bounds,
        obstacles: [...board.obstacles],
        lines: [...board.lines],
        covers: board.covers,
      }
      const resting = target ? null : parkedLead(meterNode, meterLines, parked++)
      const coil: CoilPlacement = target ?? resting!.coil
      const { points, fallback } = resting ? { points: resting.points, fallback: false } : routeClampLead(scene, meterNode, coil)
      // Later leads stay off this coil and do not run along this one.
      board.obstacles.push(coilRect(coil))
      board.lines.push(...points.slice(1).map((end, step) => ({ start: points[step]!, end })))
      return {
        meterId: meter.id,
        meterKind: kind,
        panelId,
        coilIndex: index,
        attached: !!target,
        ...(target && targets[index]!.conductor ? { conductor: targets[index]!.conductor } : {}),
        coil,
        points,
        fallback,
        leadsHidden: !!props.hideLeads && !!target,
        ...(circuitCode ? { meterName: circuitCode } : {}),
        ...(described[index] && 'name' in described[index]! ? { targetName: described[index]!.name } : {}),
        ...(described[index] && 'supply' in described[index]! ? { targetSupply: true } : {}),
        meterNode,
        diagramId: board.diagramOf.get(meterNode)!,
        scene,
        ...(props.showClampCable && target
          ? { label: `${cable.kind} ${String(cable.conductors)}×${String(cable.sectionMm2)}` }
          : {}),
      }
    })
  })
}
