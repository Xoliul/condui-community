/**
 * How far a cable set on a domotica module output (`domoticaProps.endpointOutputWires`) reaches: it
 * is the wire leaving the module, so it runs into the first symbol of the main run and into the first
 * symbol of each leg that taps the output wire itself. Wires further along take the circuit cable
 * unless they have their own. The drawing, the cable topology and validation all ask this module.
 */
import type { CableSpec, Endpoint, Panel } from '@/types/schema'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getDomoticaOutputLegs } from './domoticaForkLegs'

type OutputWire = NonNullable<NonNullable<Endpoint['domoticaProps']>['endpointOutputWires']>[number]

/** The symbols of one output (in circuit order) that the output wire itself runs into. */
export function getDomoticaOutputWireHeads(members: readonly Endpoint[]): Set<string> {
  const moduleId = members[0]?.domoticaChildProps?.parentEndpointId
  return new Set(getDomoticaOutputLegs(members)
    .filter((leg) => leg.leg === 0 || leg.afterEndpointId === moduleId)
    .flatMap((leg) => (leg.members[0] ? [leg.members[0].id] : [])))
}

/** The output wire running into a symbol; undefined for any symbol further along its output. */
export function getIncomingDomoticaOutputWire(
  endpoints: readonly Endpoint[], endpointId: string
): OutputWire | undefined {
  const ref = endpoints.find((endpoint) => endpoint.id === endpointId)?.domoticaChildProps
  if (!ref) return undefined
  const members = endpoints.filter((endpoint) => endpoint.domoticaChildProps?.parentEndpointId === ref.parentEndpointId &&
    endpoint.domoticaChildProps.outputGroup === ref.outputGroup && endpoint.domoticaChildProps.outputIndex === ref.outputIndex)
  if (!getDomoticaOutputWireHeads(members).has(endpointId)) return undefined
  const props = endpoints.find((endpoint) => endpoint.id === ref.parentEndpointId)?.domoticaProps
  return (ref.outputGroup === 'control' ? props?.controlOutputWires : props?.endpointOutputWires)?.[ref.outputIndex]
}

/** The output cable per symbol it runs into, for every circuit of the project. */
export function buildDomoticaOutputCableIndex(panels: readonly Panel[]): Map<string, CableSpec> {
  const index = new Map<string, CableSpec>()
  for (const circuit of [...walkPanels(panels)].flatMap(collectCircuits)) {
    for (const endpoint of circuit.endpoints) {
      if (!endpoint.domoticaChildProps) continue
      const cable = getIncomingDomoticaOutputWire(circuit.endpoints, endpoint.id)?.cable
      if (cable) index.set(endpoint.id, cable)
    }
  }
  return index
}
