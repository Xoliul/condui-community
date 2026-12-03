import { walkPanels } from '@/lib/panel/panelTree'
import { getEffectiveCircuitPhaseState } from '@/lib/wires/phaseAssignment'
import type { Circuit, Endpoint, Installation, Panel } from '@/types/schema'

/** Map key in the one-wire note scope for a socket's derived phase mark. */
export function socketPhaseMarkKey(endpointId: string): string {
  return `socket-phase:${endpointId}`
}

function* circuitsOf(panels: Iterable<Panel>): Generator<Circuit> {
  for (const panel of panels) {
    yield* panel.circuits
    for (const protection of panel.protections) yield* protection.circuits ?? []
  }
}

/**
 * Sockets on a three-phase circuit are marked "3N" (with neutral) or "3". The mark is
 * derived, never stored, and shown once per circuit: on its last socket.
 */
export function addSocketPhaseMarks(
  notes: Map<string, string>,
  panels: Panel[],
  installation: Installation | undefined,
  drawnPanels: Iterable<Panel> = walkPanels(panels),
): void {
  for (const circuit of circuitsOf(drawnPanels)) {
    const sockets = circuit.endpoints.filter((endpoint) => endpoint.type === 'socket')
    if (!sockets.length) continue
    const { assignment } = getEffectiveCircuitPhaseState(
      circuit,
      panels,
      installation?.nominalVoltage?.system,
      installation,
    )
    if (assignment?.kind !== 'three_phase') continue
    const mark = assignment.neutral === 'used' ? '3N' : '3'
    const last = lastSocket(circuit, sockets)
    if (last) notes.set(socketPhaseMarkKey(last), mark)
  }
}

/** The socket furthest along the circuit: on its last branch that has one. */
function lastSocket(circuit: Circuit, sockets: Endpoint[]): string | undefined {
  const socketIds = new Set(sockets.map((endpoint) => endpoint.id))
  const ordered = (circuit.branches ?? []).flatMap((branch) => branch.endpointIds.filter((id) => socketIds.has(id)))
  return ordered.at(-1) ?? sockets.at(-1)?.id
}

/** One line under or beside a socket: the derived phase mark and the entered amp rating. */
export function formatSocketMark(
  ratingA: number | undefined,
  phaseMark: string | undefined,
): string {
  return [phaseMark, ratingA ? `${ratingA}A` : ''].filter(Boolean).join(' ')
}
