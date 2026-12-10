import type { Circuit, Panel, WireSegment } from '@/types/schema'
import type { LayoutNode } from './layoutTree'
import { getCircuitWirePropertiesForDomain, applyNodeWireInset } from './circuitWireDerivationSupport'
import { generateId } from '@/utils/id'

/**
 * Wires of contacts in parallel (`Branch.parallelTo`): from the host row before the run up to the leg, through its
 * contacts, and back down to the host row after the run. The joins are geometry on the host row's own cable, never
 * an invented junction box. With nothing after the run, the host row is extended to the joining point.
 */
export function deriveParallelLegWires(mcb: LayoutNode, circuit: Circuit, panel: Panel): WireSegment[] {
  if (!circuit.branches?.some((branch) => branch.parallelTo)) return []
  const rows = mcb.children.filter((node) => node.type === 'branch')
  const endpoints = new Map(rows.flatMap((row) => row.children.filter((node) => node.type === 'endpoint').map((node) => [node.domainId!, node] as const)))
  const result: WireSegment[] = []
  for (const row of rows) {
    const layout = row.branchLayout
    const join = layout?.parallelTo
    if (!layout || !join) continue
    const nodes = row.children.filter((node) => node.type === 'endpoint')
    const first = nodes[0], last = nodes.at(-1)
    const runFirst = endpoints.get(join.firstEndpointId), runLast = endpoints.get(join.lastEndpointId)
    if (!first || !last || !runFirst || !runLast) continue
    const wire = (fromId: string | undefined, toId: string | undefined, anchor: string, startPoint: { x: number; y: number }, endPoint: { x: number; y: number }, type: WireSegment['type']): WireSegment => ({
      ...getCircuitWirePropertiesForDomain(circuit, 'AC', { fromElementType: 'endpoint', fromElementId: fromId, toElementType: 'endpoint', toElementId: toId, domain: 'AC' }),
      id: generateId(), type, hideWireLabel: true, circuitId: circuit.id, panelId: panel.id, domain: 'AC',
      fromElementId: fromId, fromElementType: 'endpoint', toElementId: toId, toElementType: 'endpoint', wireAnchor: anchor, startPoint, endPoint,
    })
    // Join points come from the placed contacts, so they follow every later shift and mirror of the row.
    const hostNodes = rows.find((other) => other.children.some((node) => node.type === 'endpoint' && node.domainId === join.firstEndpointId))
      ?.children.filter((node) => node.type === 'endpoint') ?? []
    const hostLayout = rows.find((other) => other.children.includes(runFirst))?.branchLayout
    const direction = Math.sign((hostNodes.at(-1)?.bounds.x ?? runLast.bounds.x) - (hostNodes[0]?.bounds.x ?? runFirst.bounds.x)) ||
      Math.sign(runFirst.bounds.x - (hostLayout?.branchX ?? runFirst.bounds.x)) || 1
    const legY = layout.branchY, hostY = runFirst.bounds.y
    const startX = runFirst.bounds.x - direction * join.beforeGap, endX = runLast.bounds.x + direction * join.afterGap
    const leave = { x: startX, y: hostY }, up = { x: startX, y: legY }
    const rejoin = { x: endX, y: hostY }, down = { x: endX, y: legY }
    const into = `circuit:${circuit.id}:into:endpoint:${first.domainId}:AC`
    result.push(wire(runFirst.domainId, first.domainId, into, leave, up, 'vertical'))
    result.push(wire(runFirst.domainId, first.domainId, into, up, applyNodeWireInset({ x: first.bounds.x, y: legY }, up, first), 'branch'))
    for (let index = 1; index < nodes.length; index++) {
      const from = nodes[index - 1]!, to = nodes[index]!
      const fromPoint = { x: from.bounds.x, y: from.bounds.y }, toPoint = { x: to.bounds.x, y: to.bounds.y }
      result.push(wire(from.domainId, to.domainId, `circuit:${circuit.id}:into:endpoint:${to.domainId}:AC`,
        applyNodeWireInset(fromPoint, toPoint, from), applyNodeWireInset(toPoint, fromPoint, to), 'branch'))
    }
    const out = `circuit:${circuit.id}:parallel:${layout.storedBranchId}:AC`
    result.push(wire(last.domainId, runLast.domainId, out, applyNodeWireInset({ x: last.bounds.x, y: legY }, down, last), down, 'branch'))
    result.push(wire(last.domainId, runLast.domainId, out, down, rejoin, 'vertical'))
    // Nothing drawn after the run on the host row yet: carry the host wire on to the joining point.
    const hostFollows = rows.some((other) => other.branchLayout?.storedBranchId !== layout.storedBranchId &&
      other.children.some((node) => node.type === 'endpoint' && node.domainId === runLast.domainId) &&
      other.children.filter((node) => node.type === 'endpoint').at(-1)?.domainId !== runLast.domainId)
    const forkFollows = circuit.branches!.some((branch) => branch.forkFrom?.afterEndpointId === join.lastEndpointId)
    if (!hostFollows && !forkFollows) {
      const from = { x: runLast.bounds.x, y: hostY }
      result.push(wire(runLast.domainId, undefined, `circuit:${circuit.id}:parallel-end:${layout.storedBranchId}:AC`,
        applyNodeWireInset(from, rejoin, runLast), rejoin, 'branch'))
    }
  }
  return result
}
