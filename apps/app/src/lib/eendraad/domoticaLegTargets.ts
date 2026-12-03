/** Where a new leg may start: after a symbol on a module's output that something already follows. */
import type { Circuit, Endpoint } from '@/types/schema'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import { canStartDomoticaLeg, getDomoticaOutputFeeds, nextDomoticaLegNumber } from './domoticaForkLegs'

function outputMembers(circuit: Pick<Circuit, 'endpoints'>, tap: Endpoint): Endpoint[] {
  const ref = tap.domoticaChildProps!
  return circuit.endpoints.filter((endpoint) => endpoint.domoticaChildProps?.parentEndpointId === ref.parentEndpointId &&
    endpoint.domoticaChildProps.outputIndex === ref.outputIndex)
}

/**
 * The leg a symbol dropped on this leg spot would start; null when no leg can start there. `tapId` is the
 * symbol the leg starts after, or the module itself with `outputIndex`: a leg on that output's wire.
 */
export function getDomoticaLegStart(
  circuit: Pick<Circuit, 'endpoints'>, tapId: string, outputIndex?: number
): Endpoint['domoticaChildProps'] | null {
  const tap = circuit.endpoints.find((endpoint) => endpoint.id === tapId)
  if (tap?.symbol === 'domotica' && outputIndex !== undefined) return getDomoticaOutputWireLegStart(circuit, tap, outputIndex)
  if (!tap || !canStartDomoticaLeg(tap)) return null
  const ref = tap.domoticaChildProps!
  const module = circuit.endpoints.find((endpoint) => endpoint.id === ref.parentEndpointId)
  if (!module || module.symbol !== 'domotica') return null
  const members = outputMembers(circuit, tap)
  // As with other forks, something must already follow; otherwise the symbol simply continues the run.
  if (![...getDomoticaOutputFeeds(members).values()].includes(tapId)) return null
  return {
    parentEndpointId: ref.parentEndpointId, outputGroup: ref.outputGroup, outputIndex: ref.outputIndex,
    fork: { afterEndpointId: tapId, leg: nextDomoticaLegNumber(members, tapId) },
  }
}

/** A leg on the wire of an output that already carries something: it taps the wire at the module. */
function getDomoticaOutputWireLegStart(
  circuit: Pick<Circuit, 'endpoints'>, module: Endpoint, outputIndex: number
): Endpoint['domoticaChildProps'] | null {
  const members = circuit.endpoints.filter((endpoint) => endpoint.domoticaChildProps?.parentEndpointId === module.id &&
    endpoint.domoticaChildProps.outputGroup === 'endpoint' && endpoint.domoticaChildProps.outputIndex === outputIndex)
  if (!members.length) return null
  return {
    parentEndpointId: module.id, outputGroup: 'endpoint', outputIndex,
    fork: { afterEndpointId: module.id, leg: nextDomoticaLegNumber(members, module.id) },
  }
}

/**
 * Whether moving the symbol `movedId` onto this leg spot starts a leg: once it has left its place,
 * the spot must still be one, and a module never starts a leg.
 */
export function canMoveOntoDomoticaLeg(
  circuit: Pick<Circuit, 'endpoints'> | undefined, movedId: string,
  target: Pick<DropTarget, 'domoticaLegAfter' | 'domoticaLegOutput'>
): boolean {
  if (!circuit || !target.domoticaLegAfter) return false
  if (circuit.endpoints.find((endpoint) => endpoint.id === movedId)?.symbol === 'domotica') return false
  const remaining = { endpoints: circuit.endpoints.filter((endpoint) => endpoint.id !== movedId) }
  return !!getDomoticaLegStart(remaining, target.domoticaLegAfter, target.domoticaLegOutput)
}

/** Whether `endpointId` is on a leg that starts after `symbolId`, directly or through further legs. */
export function isOnDomoticaLegOf(circuit: Pick<Circuit, 'endpoints'>, endpointId: string, symbolId: string): boolean {
  const seen = new Set<string>()
  let current: string | undefined = endpointId
  while (current && !seen.has(current)) {
    seen.add(current)
    current = circuit.endpoints.find((endpoint) => endpoint.id === current)?.domoticaChildProps?.fork?.afterEndpointId
    if (current === symbolId) return true
  }
  return false
}

/** Whether `endpointId` on a module output gets its cable straight from `feederId`. */
export function isFedByDomoticaSymbol(circuit: Pick<Circuit, 'endpoints'>, endpointId: string, feederId: string): boolean {
  const endpoint = circuit.endpoints.find((candidate) => candidate.id === endpointId)
  return !!endpoint?.domoticaChildProps &&
    getDomoticaOutputFeeds(outputMembers(circuit, endpoint)).get(endpointId) === feederId
}

export function domoticaLegDropTarget(panelId: string, circuitId: string, tapId: string, outputIndex?: number): DropTarget {
  return {
    type: 'endpoint', panelId, circuitId, endpointId: tapId, domoticaLegAfter: tapId, wireDomain: 'AC',
    ...(outputIndex !== undefined ? { domoticaLegOutput: outputIndex } : {}),
  }
}

/** The used outputs of `module`: each can take a leg on its wire. */
export function getDomoticaWireLegOutputs(circuit: Pick<Circuit, 'endpoints'>, module: Endpoint): number[] {
  if (module.symbol !== 'domotica') return []
  return [...new Set(circuit.endpoints.flatMap((endpoint) => endpoint.domoticaChildProps?.parentEndpointId === module.id &&
    endpoint.domoticaChildProps.outputGroup === 'endpoint' ? [endpoint.domoticaChildProps.outputIndex] : []))].sort((a, b) => a - b)
}

export function domoticaLegInsertionTargets(panelId: string, circuit: Circuit): DropTarget[] {
  return [
    ...circuit.endpoints.filter((endpoint) => endpoint.symbol !== 'domotica' && getDomoticaLegStart(circuit, endpoint.id))
      .map((endpoint) => domoticaLegDropTarget(panelId, circuit.id, endpoint.id)),
    ...circuit.endpoints.flatMap((module) => getDomoticaWireLegOutputs(circuit, module)
      .map((output) => domoticaLegDropTarget(panelId, circuit.id, module.id, output))),
  ]
}
