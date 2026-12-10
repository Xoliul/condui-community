import type { ProjectV2 } from '@/types/projectV2'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { healParallelLegs } from '@/lib/eendraad/parallelSwitching'
import { syncSequentialEndpointBranchLabelsToCircuit } from '@/lib/eendraad/automaticEndpointBranchNaming'

/**
 * After any command: a parallel leg whose run was cut, moved or emptied becomes an ordinary row at the end of its
 * circuit (its contacts are kept), and an empty leg is removed. Returns the ids of the circuits that changed.
 */
export function healProjectParallelLegs(draft: ProjectV2): string[] {
  const changed: string[] = []
  for (const circuit of [...walkPanels(getProjectElectricalPanels(draft))].flatMap(collectCircuits)) {
    if (!circuit.branches?.some((branch) => branch.parallelTo)) continue
    const before = circuit.branches.length
    const { circuit: healed, healedLegIds } = healParallelLegs(circuit)
    if (!healedLegIds.length && healed.branches!.length === before) continue
    circuit.branches = healed.branches
    syncSequentialEndpointBranchLabelsToCircuit(circuit)
    changed.push(circuit.id)
  }
  return changed
}
