import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import type { Circuit, Endpoint } from '@/types/schema'
import { getDomoticaOutputFeeds, getDomoticaOutputLegs } from '@/lib/eendraad/domoticaForkLegs'
import { getBranchStems, hasOneWireRisers } from '@/lib/eendraad/oneWireRisers'

function domoticaOutputs(endpoints: readonly Endpoint[]): Endpoint[][] {
  const outputs = new Map<string, Endpoint[]>()
  for (const endpoint of endpoints) {
    const ref = endpoint.domoticaChildProps
    if (!ref) continue
    const key = `${ref.parentEndpointId}:${ref.outputIndex}`
    outputs.set(key, [...(outputs.get(key) ?? []), endpoint])
  }
  return [...outputs.values()]
}

/** Domotica symbols fed straight from a junction whose output splits: each starts a cable of its own there. */
export function getDomoticaLegAttachments(endpoints: readonly Endpoint[]): Map<string, string> {
  const result = new Map<string, string>()
  for (const members of domoticaOutputs(endpoints)) {
    const taps = new Set(getDomoticaOutputLegs(members).slice(1).map((leg) => leg.afterEndpointId))
    for (const [id, feed] of getDomoticaOutputFeeds(members)) if (feed && taps.has(feed)) result.set(id, feed)
  }
  return result
}

/** What feeds each symbol of a split output: the symbol before it on its own run, or the module. */
export function getDomoticaRunFeeders(endpoints: readonly Endpoint[]): Map<string, string> {
  const result = new Map<string, string>()
  for (const members of domoticaOutputs(endpoints)) {
    if (getDomoticaOutputLegs(members).length < 2) continue
    for (const [id, feed] of getDomoticaOutputFeeds(members))
      result.set(id, feed ?? members[0]!.domoticaChildProps!.parentEndpointId)
  }
  return result
}

/**
 * Whether the cable run ending at `previousId` goes on to `endpointId`. A split output has several
 * runs, and the stored order does not say which one a symbol is on.
 */
export function createDomoticaRunContinuation(endpoints: readonly Endpoint[]) {
  const legStarts = getDomoticaLegAttachments(endpoints)
  const feeders = getDomoticaRunFeeders(endpoints)
  return (endpointId: string, previousId: string): boolean =>
    !legStarts.has(endpointId) && (feeders.get(endpointId) ?? previousId) === previousId
}

interface UnitStop {
  endpoint: { id: string }
}

/**
 * A one-wire fork leg starts in the box of the point it is attached to, so its cable can only
 * be fed from there. Nearest-first feeding must not reach the leg before that point: otherwise
 * the attachment point (a switch, say) ends up fed from its own fork light.
 */
export function createForkLegFeeders<Point>(circuit: Pick<Circuit, 'branches'> & Partial<Pick<Circuit, 'endpoints'>>) {
  // The first symbol of an output stays unattached: it is fed from where the output's wire starts.
  const modules = new Set((circuit.endpoints ?? []).flatMap((endpoint) => endpoint.domoticaChildProps?.parentEndpointId ?? []))
  const attachmentByFirstEndpoint = new Map([
    ...[...getDomoticaRunFeeders(circuit.endpoints ?? [])].filter(([, feed]) => !modules.has(feed)),
    ...getDomoticaLegAttachments(circuit.endpoints ?? []),
  ])
  for (const branch of circuit.branches ?? []) {
    const first = branch.endpointIds[0]
    if (branch.forkFrom && first) attachmentByFirstEndpoint.set(first, branch.forkFrom.afterEndpointId)
  }
  // A riser is its own cable run: its first root is fed from the protection, later roots chain
  // only inside their own run. Circuits without risers skip this entirely.
  const stems = hasOneWireRisers(circuit) ? getBranchStems(circuit.branches ?? []) : null
  const stemOfEndpoint = new Map<string, number>()
  const firstOfRiser = new Set<string>()
  if (stems) {
    const seenStems = new Set<number>()
    for (const branch of circuit.branches ?? []) {
      branch.endpointIds.forEach((id) => stemOfEndpoint.set(id, stems.get(branch.id) ?? 0))
      const stem = branch.stem ?? 0
      if (isOneWireRootRow(branch) && stem > 0 && branch.endpointIds[0] && !seenStems.has(stem)) {
        seenStems.add(stem)
        firstOfRiser.add(branch.endpointIds[0])
      }
    }
  }
  const reached = new Map<string, Point>()
  return {
    reach(endpointId: string, point: Point) {
      reached.set(endpointId, point)
    },
    /**
     * The points a unit may be fed from: its attachment point once reached, nothing while that
     * point is still pending, else every live point (also when the attachment is not on the plan).
     */
    candidates(
      unit: readonly UnitStop[],
      pending: readonly (readonly UnitStop[])[],
      live: readonly Point[],
      endpointOfPoint?: (point: Point) => string | undefined
    ): readonly Point[] {
      const attachment = attachmentByFirstEndpoint.get(unit[0]!.endpoint.id)
      if (!attachment && stems && endpointOfPoint) {
        const first = unit[0]!.endpoint.id
        const stem = stemOfEndpoint.get(first) ?? 0
        return live.filter((point) => {
          const owner = endpointOfPoint(point)
          return owner === undefined || (!firstOfRiser.has(first) && stemOfEndpoint.get(owner) === stem)
        })
      }
      if (!attachment) return live
      const point = reached.get(attachment)
      if (point !== undefined) return [point]
      const waiting = pending.some((other) => other.some((stop) => stop.endpoint.id === attachment))
      return waiting ? [] : live
    },
  }
}
