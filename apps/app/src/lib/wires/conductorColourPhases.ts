import type { ElectricalDomain, Installation, Panel } from '@/types/schema'
import { findCircuit, resolveNeutralPresent } from './conductorMarks'
import { getEffectiveCircuitPhaseState, getInstallationPhases } from './phaseAssignment'

/**
 * The names a wire's active cores carry, for `resolveConductorColours`: `L1`, `L2`, `L3` and `N`
 * from the circuit's effective phases (else the installation's voltage system), `+` and `−` for a
 * DC wire. Phases never change a multicore's colours, only which function each core is labelled.
 */
export function resolveConductorPhases({
  domain,
  circuitId,
  panels,
  installation,
}: {
  domain?: ElectricalDomain
  circuitId?: string
  panels: readonly Panel[]
  installation?: Installation
}): string[] {
  if (domain === 'DC') return ['+', '−']
  const system = installation?.nominalVoltage?.system
  const circuit = circuitId ? findCircuit(panels, circuitId) : undefined
  const assignment = circuit
    ? getEffectiveCircuitPhaseState(circuit, [...panels], system, installation).assignment
    : undefined
  const assigned = assignment && assignment.kind !== 'inherit' && assignment.kind !== 'dc'
    ? assignment.phases
    : undefined
  const lines = (assigned?.length ? assigned : getInstallationPhases(system))
    .filter((phase) => phase !== 'N' && phase !== 'PE')
  const neutral = resolveNeutralPresent({ domain, circuitId, panels, installation })
  return [...(lines.length ? lines : ['L1']), ...(neutral ? ['N'] : [])]
}
