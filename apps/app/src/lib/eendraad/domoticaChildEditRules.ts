/**
 * What a property edit may write into `domoticaChildProps`, the place of a symbol on a module
 * output. Only changes are judged: saved data that already breaks a rule stays editable.
 */
import type { Circuit, Endpoint, Panel } from '@/types/schema'
import { findEndpointById } from './projectElectricalDomain'
import { getDomoticaLineKey } from './domoticaForkLegs'

type ChildRef = NonNullable<Endpoint['domoticaChildProps']>

export interface DomoticaChildRefusal {
  code: string
  message: string
}

export const DOMOTICA_OUTPUT_MOVE_MESSAGE =
  'Move a symbol to another module output with electrical.moveEndpoints; editing its output number does not move it.'
export const DOMOTICA_LEG_ANCHOR_MESSAGE =
  'A leg starts after the module or after a symbol on the same output that something already follows.'

const sameOutput = (a: ChildRef, b: ChildRef) =>
  a.parentEndpointId === b.parentEndpointId && a.outputGroup === b.outputGroup && a.outputIndex === b.outputIndex

function checkLegAnchor(endpoints: readonly Endpoint[], endpoint: Endpoint, ref: ChildRef): boolean {
  const fork = ref.fork!
  if (!Number.isInteger(fork.leg) || fork.leg < 1 || fork.afterEndpointId === endpoint.id) return false
  const members = endpoints.filter((candidate) => candidate.domoticaChildProps && sameOutput(candidate.domoticaChildProps, ref))
  // On the output wire itself the output must still have its main run.
  if (fork.afterEndpointId === ref.parentEndpointId) return members.some((member) => !member.domoticaChildProps!.fork)
  const anchor = members.find((member) => member.id === fork.afterEndpointId)
  if (!anchor) return false
  // Legs that point at each other would have no route from the module.
  const seen = new Set<string>()
  for (let cursor: Endpoint | undefined = anchor; cursor;) {
    if (cursor.id === endpoint.id || seen.has(cursor.id)) return false
    seen.add(cursor.id)
    const after: string | undefined = cursor.domoticaChildProps?.fork?.afterEndpointId
    cursor = members.find((member) => member.id === after)
  }
  const line = members.filter((member) => getDomoticaLineKey(member) === getDomoticaLineKey(anchor))
  return line.findIndex((member) => member.id === anchor.id) < line.length - 1
}

/**
 * Why changing `before` into `after` is refused, or null. `endpoints` are the circuit's endpoints
 * with every edit of the same command applied, in circuit order.
 */
export function getDomoticaChildEditRefusal(
  endpoints: readonly Endpoint[], before: Endpoint, after: Endpoint
): DomoticaChildRefusal | null {
  const ref = after.domoticaChildProps
  if (!ref) return null
  const previous = before.domoticaChildProps
  const moved = !previous || !sameOutput(previous, ref)
  const parent = endpoints.find((endpoint) => endpoint.id === ref.parentEndpointId)
  if (moved && parent?.symbol === 'domotica' && ref.outputGroup !== 'control') {
    const outputs = parent.domoticaProps?.endpointCount ?? 1
    if (ref.outputIndex < 0 || ref.outputIndex >= outputs)
      return { code: 'domotica_output_not_found', message: `That module has ${outputs} output(s).` }
    if (previous && parent.domoticaProps?.endpointChildEndpointIds?.[ref.outputIndex] !== after.id)
      return { code: 'domotica_output_move', message: DOMOTICA_OUTPUT_MOVE_MESSAGE }
  }
  const legChanged = moved || previous?.fork?.afterEndpointId !== ref.fork?.afterEndpointId || previous?.fork?.leg !== ref.fork?.leg
  if (ref.fork && legChanged && !checkLegAnchor(endpoints, after, ref))
    return { code: 'domotica_leg_anchor', message: DOMOTICA_LEG_ANCHOR_MESSAGE }
  return null
}

/** Applies a property patch of the two domotica records; `null` clears a field. */
export function patchDomoticaRecords(endpoint: Endpoint, set: Record<string, unknown>): Endpoint {
  const next = { ...endpoint } as Endpoint & Record<string, unknown>
  for (const key of ['domoticaProps', 'domoticaChildProps']) {
    if (!(key in set)) continue
    const patch = set[key] as Record<string, unknown> | null
    if (!patch) { delete next[key]; continue }
    const record: Record<string, unknown> = { ...(next[key] as Record<string, unknown> | undefined) }
    for (const [field, value] of Object.entries(patch)) {
      if (value === null) delete record[field]
      else record[field] = value
    }
    next[key] = record
  }
  return next
}

interface PropertyEditLike {
  kind: string
  ids: readonly string[]
  set: object
}

/** The first refusal among the `domoticaChildProps` changes of one property command, or null. */
export function checkDomoticaChildEdits(
  panels: readonly Panel[], edits: readonly PropertyEditLike[]
): DomoticaChildRefusal | null {
  const projected = new Map<string, Endpoint>()
  const changed: Array<{ circuit: Circuit; before: Endpoint }> = []
  for (const edit of edits) {
    if (edit.kind !== 'endpoint') continue
    const set = edit.set as Record<string, unknown>
    if (!('domoticaProps' in set) && !('domoticaChildProps' in set)) continue
    for (const id of edit.ids) {
      const found = panels.map((panel) => findEndpointById(panel, id)).find(Boolean)
      if (!found) continue
      projected.set(id, patchDomoticaRecords(projected.get(id) ?? found.endpoint, set))
      if ('domoticaChildProps' in set) changed.push({ circuit: found.circuit, before: found.endpoint })
    }
  }
  for (const { circuit, before } of changed) {
    const endpoints = circuit.endpoints.map((endpoint) => projected.get(endpoint.id) ?? endpoint)
    const refusal = getDomoticaChildEditRefusal(endpoints, before, projected.get(before.id)!)
    if (refusal) return refusal
  }
  return null
}
