/**
 * Which output of a vertical domotica module a pointer names. Output rows are closer together than
 * their padded hit zones, so the row nearest the pointer wins, and a drop right of the last symbol
 * of an occupied output continues that output instead of adding one.
 *
 * The tree walk itself stays in findDropTarget.ts, which hands it in as `walk`.
 */
import type { Endpoint } from '@/types/schema'
import type { Point } from '@/types/ui'
import type { DropTarget, FindDropTargetOptions, HitBounds } from './findDropTarget'
import type { LayoutNode, LayoutTree } from './layoutTree'

export interface DropTreeWalk<Context> {
  root: (panel: LayoutNode) => Context
  accumulate: (node: LayoutNode, context: Context) => Context
  build: (node: LayoutNode, context: Context, position: Point) => DropTarget
  paddedBounds: (node: LayoutNode) => HitBounds
}

type Visitor<Context> = (node: LayoutNode, parentContext: Context, context: Context) => void

function walkPanels<Context extends { panelId: string }>(
  tree: LayoutTree,
  walk: DropTreeWalk<Context>,
  visitor: Visitor<Context>
): void {
  const visit = (node: LayoutNode, parentContext: Context) => {
    const context = walk.accumulate(node, parentContext)
    visitor(node, parentContext, context)
    for (const child of node.children) visit(child, context)
  }
  for (const panel of tree.panels) if (panel.domainId) visit(panel, walk.root(panel))
}

/** The output zone under the pointer whose wire is nearest to it. */
export function findDomoticaOutputSlot<Context extends { panelId: string; circuitId?: string; branchEndpoints?: string[] }>(
  tree: LayoutTree,
  position: Point,
  walk: DropTreeWalk<Context>,
  accepts: (node: LayoutNode) => boolean = () => true
): DropTarget | null {
  const best: { current: { target: DropTarget; score: number } | null } = { current: null }
  walkPanels(tree, walk, (node, _parent, context) => {
    const zone = node.hitZone
    if (node.type !== 'wire' || !node.domainId || zone?.type !== 'endpoint' || !zone.outputGroup ||
        typeof zone.outputIndex !== 'number' || !accepts(node)) return
    const bounds = walk.paddedBounds(node)
    if (position.x < bounds.left || position.x > bounds.right ||
        position.y < bounds.top || position.y > bounds.bottom) return
    const score = Math.abs(position.y - (bounds.top + bounds.bottom) / 2) * 1000 +
      Math.abs(position.x - (bounds.left + bounds.right) / 2)
    if (best.current && score >= best.current.score) return
    best.current = {
      score,
      target: {
        type: 'endpoint',
        panelId: context.panelId,
        circuitId: context.circuitId,
        endpointId: node.domainId,
        branchEndpoints: context.branchEndpoints,
        insertAfterEndpointId: node.domainId,
        domoticaOutput: { group: zone.outputGroup, index: zone.outputIndex, expands: zone.outputExpands },
      },
    }
  })
  return best.current?.target ?? null
}

/** Rows of a vertical module: padded zones right of the box. Horizontal columns have no padding. */
function isVerticalRowZoneRightOfBox(node: LayoutNode, position: Point): boolean {
  return !!node.hitZone?.padding && !node.hitZone.outputExpands && position.x >= node.bounds.x
}

function isBoard(node: LayoutNode): boolean {
  return (node.domainRef as Endpoint | undefined)?.symbol === 'panel_distribution'
}

/** The symbol a hit would add behind: its "after" zone, the symbol itself, or the branch wire past it. */
function symbolTheDropFollows(target: DropTarget): string | null | undefined {
  if (target.domoticaChildDropIntent === 'insertBefore') return null
  if (target.domoticaChildDropIntent) return target.endpointId
  if (target.type !== 'circuit' || !target.branchId) return null
  return target.insertAfterEndpointId === undefined
    ? target.branchEndpoints?.at(-1) : target.insertAfterEndpointId
}

/** The output target for a hit on or behind the board that ends it; null for any other symbol. */
function boardOutputTarget<Context extends { panelId: string; circuitId?: string; branchEndpoints?: string[] }>(
  tree: LayoutTree,
  endpointId: string,
  target: DropTarget,
  walk: DropTreeWalk<Context>,
  options?: FindDropTargetOptions
): DropTarget | null {
  const found: { current: DropTarget | null } = { current: null }
  walkPanels(tree, walk, (node, _parent, context) => {
    if (node.type !== 'endpoint' || node.domainId !== endpointId || !isBoard(node) ||
        options?.movingEndpointIds?.includes(node.domainId!)) return
    const ref = (node.domainRef as Endpoint).domoticaChildProps
    if (!ref || ref.fork || ref.outputGroup !== 'endpoint') return
    found.current = {
      type: 'endpoint',
      panelId: context.panelId,
      circuitId: context.circuitId,
      endpointId: ref.parentEndpointId,
      branchEndpoints: target.branchEndpoints,
      insertAfterEndpointId: ref.parentEndpointId,
      domoticaOutput: { group: 'endpoint', index: ref.outputIndex },
    }
  })
  return found.current
}

/**
 * Refines a hit on an output wire of a vertical module to the nearest row. Right of the centre of the
 * last symbol of that row it becomes the target of that symbol's own "after" zone, and remembers the
 * row (`domoticaWireRow`) for symbols that belong in front of the load.
 *
 * The bottom row runs along the circuit's branch, whose own wire zone reaches further than the output
 * zone. A hit on that branch right of the last symbol of a row is the same drop.
 *
 * A distribution board stays last on its output: a hit behind it is a drop on the output itself,
 * which puts the symbol in front of the board.
 */
export function resolveDomoticaOutputRowDrop<Context extends { panelId: string; circuitId?: string; branchEndpoints?: string[] }>(
  tree: LayoutTree,
  position: Point,
  target: DropTarget,
  walk: DropTreeWalk<Context>,
  options?: FindDropTargetOptions
): DropTarget {
  const resolved = nearestRowDrop(tree, position, target, walk, options)
  const behind = symbolTheDropFollows(resolved)
  return (behind && boardOutputTarget(tree, behind, resolved, walk, options)) || resolved
}

function nearestRowDrop<Context extends { panelId: string; circuitId?: string; branchEndpoints?: string[] }>(
  tree: LayoutTree,
  position: Point,
  target: DropTarget,
  walk: DropTreeWalk<Context>,
  options?: FindDropTargetOptions
): DropTarget {
  const onOutputWire = !!target.domoticaOutput && !target.domoticaOutput.expands && !!target.endpointId
  const onBranchWire = target.type === 'circuit' && !!target.branchId && !!target.branchEndpoints?.length
  if (!onOutputWire && !onBranchWire) return target
  const rowWalk = onOutputWire ? walk : {
    ...walk,
    paddedBounds: (node: LayoutNode) => {
      const bounds = walk.paddedBounds(node)
      return { ...bounds, right: Math.max(bounds.right, position.x) }
    },
  }
  const row = findDomoticaOutputSlot(tree, position, rowWalk, (node) =>
    isVerticalRowZoneRightOfBox(node, position) &&
    (onOutputWire || target.branchEndpoints!.includes(node.domainId!)))
  if (!row?.domoticaOutput) return target
  const moduleId = row.endpointId!
  const index = row.domoticaOutput.index
  const moving = options?.movingEndpointIds ?? []

  const last: { current: { node: LayoutNode; context: Context } | null } = { current: null }
  walkPanels(tree, walk, (node, parentContext) => {
    const endpoint = node.type === 'endpoint' ? (node.domainRef as Endpoint | undefined) : undefined
    const ref = endpoint?.domoticaChildProps
    if (!ref || ref.fork || ref.parentEndpointId !== moduleId || ref.outputIndex !== index ||
        moving.includes(node.domainId ?? '')) return
    if (!last.current || node.bounds.x > last.current.node.bounds.x) last.current = { node, context: parentContext }
  })
  // Keep the hit itself when it already names this row, so its own node stays highlighted.
  const sameRow = target.endpointId === moduleId && target.domoticaOutput?.index === index
  const otherwise = onOutputWire && !sameRow ? row : target
  if (!last.current || position.x <= last.current.node.bounds.x) return otherwise
  const { node, context } = last.current
  const after = node.children.find((child) => child.id.endsWith('-drop-after'))
  if (!after) return otherwise
  return {
    ...walk.build(after, walk.accumulate(node, context), position),
    domoticaWireRow: { moduleId, index },
  }
}
