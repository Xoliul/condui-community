/** Wires of the legs that split off a domotica output after a junction box or terminal strip. */
import type { Endpoint } from '@/types/schema'
import { generateId } from '@/utils/project'
import { getDomoticaOutputLegs } from '@/lib/eendraad/domoticaForkLegs'
import { applyNodeWireInset } from './circuitWireDerivationSupport'
import type { LayoutNode } from './layoutTree'
import { DOMOTICA_LEG_RISER_OFFSET } from './domoticaLegConstants'
import type { WireSegment } from '@/types/schema'

export { DOMOTICA_LEG_RISER_OFFSET }

/**
 * Takes the symbols of one output and returns the nodes of its main run. For every leg it appends the
 * riser from just after the starting symbol and the pieces along the leg. A horizontal module's
 * chain runs upward, so its legs are the transposed drawing: the connector leaves the run just above
 * the junction, runs right to the leg's column, and the leg then runs upward.
 */
export function appendDomoticaLegWires(
  segments: WireSegment[],
  nodes: LayoutNode[],
  circuitEndpoints: readonly Endpoint[],
  /** Everything the pieces of this output share: cable, routing, circuit, output. */
  shared: Omit<WireSegment, 'id' | 'startPoint' | 'endPoint'>,
  horizontal = false,
  /** Where the output wire leaves the module: legs that name the module tap the wire here. */
  outputStart?: { x: number; y: number },
  /** Cable and routing of the pieces past a symbol; the output wire itself ends at its first symbol. */
  further: Partial<WireSegment> = {}
): LayoutNode[] {
  const byId = new Map(nodes.map((node) => [node.domainId!, node]))
  // Chain order is the circuit's order, not the order the nodes were placed in.
  const ordered = circuitEndpoints.filter((endpoint) => byId.has(endpoint.id))
  const [main, ...legs] = getDomoticaOutputLegs(ordered)
  if (!legs.length) return nodes
  for (const leg of legs) {
    const tap = byId.get(leg.afterEndpointId!)
    const tapPoint = tap ? { x: tap.bounds.x, y: tap.bounds.y } : outputStart
    if (!tapPoint) continue
    const tapId = tap?.domainId ?? leg.afterEndpointId
    const members = leg.members.map((member) => byId.get(member.id)!)
    const first = members[0]!
    // Just past the junction (or the module's port), so the riser stays clear of the cable text on the piece it leaves.
    const tapX = tapPoint.x + DOMOTICA_LEG_RISER_OFFSET
    const tapY = tapPoint.y - DOMOTICA_LEG_RISER_OFFSET
    const corner = horizontal ? { x: first.bounds.x, y: tapY } : { x: tapX, y: first.bounds.y }
    // A leg on the output wire carries that wire up to its first symbol; any other leg starts past one.
    const lead = tap ? { ...shared, ...further } : shared
    segments.push({
      ...lead, id: generateId(), startPoint: horizontal ? { x: tapPoint.x, y: tapY } : { x: tapX, y: tapPoint.y }, endPoint: corner,
      fromElementId: tapId, fromElementType: 'endpoint', toElementId: undefined, toElementType: undefined,
      hideWireLabel: true,
    })
    members.forEach((node, index) => {
      const previous = members[index - 1]
      const from = previous ? { x: previous.bounds.x, y: previous.bounds.y } : corner
      const to = { x: node.bounds.x, y: node.bounds.y }
      segments.push({
        ...(previous ? { ...shared, ...further } : lead), id: generateId(),
        startPoint: previous ? applyNodeWireInset(from, to, previous) : from, endPoint: applyNodeWireInset(to, from, node),
        fromElementId: previous?.domainId ?? tapId, fromElementType: 'endpoint',
        toElementId: node.domainId, toElementType: 'endpoint', hideWireLabel: true,
      })
    })
  }
  return main!.members.map((member) => byId.get(member.id)!)
}
