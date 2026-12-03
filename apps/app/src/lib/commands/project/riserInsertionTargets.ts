import type { DropTarget } from '@/lib/layout/findDropTarget'
import type { Circuit } from '@/types/schema'
import { canEditOneWireRisers, getBranchStems, getMaxStem, hasOneWireRisers } from '@/lib/eendraad/oneWireRisers'
import { getRootRowsBeforeStem, getStemRootCount } from '@/lib/eendraad/trunkDeviceStems'
import { hasOneWireForks } from '@/lib/eendraad/oneWireForkProject'
import { emptyBranchTarget } from './forkRiserSemanticTarget'

/**
 * Row destinations of one ordinary circuit with forks or risers, in the values the editor's drop zones carry: the
 * new-riser zone, the slot that fills an empty riser, and the root gaps of every cable run that already holds a row
 * (`branchStem` + `branchInsertIndex`, an index into the stored branch list; a gap never splits a row from its legs).
 * The caller dry-runs each one, so only possible drops are offered.
 */
export function riserInsertionTargets(panelId: string, circuit: Circuit): DropTarget[] {
  if (!circuit.endpoints.length || !canEditOneWireRisers(circuit)) return []
  const base = { type: 'circuit' as const, panelId, circuitId: circuit.id }
  const branches = circuit.branches ?? []
  const targets: DropTarget[] = [{ ...base, newRiser: true, branchEndpoints: [] }]
  for (const branch of branches) {
    const empty = !branch.forkFrom && (branch.stem ?? 0) > 0 ? emptyBranchTarget(panelId, circuit, branch) : null
    if (empty) targets.push(empty)
  }
  const stems = getBranchStems(branches)
  if (!branches.length || !stems || !hasOneWireForks(circuit)) return targets
  for (let stem = 0; stem <= getMaxStem(circuit); stem++) {
    const rows = branches.flatMap((branch, index) => stems.get(branch.id) === stem ? [{ branch, index }] : [])
    // A riser that only holds its empty row is filled through that row, not through a gap next to it.
    if (!rows.some(({ branch }) => branch.endpointIds.length || !branch.keepEmpty || branch.forkFrom)) continue
    const first = rows[0]!.index
    const last = rows.at(-1)!.index
    for (let index = first; index <= last + 1; index++) {
      if (!branches[index]?.forkFrom) targets.push({ ...base, branchStem: stem, branchInsertIndex: index })
    }
  }
  return targets
}

/**
 * Slots for a trunk device (meter, switch, relay, terminal strip, junction) on a circuit with risers, in the values
 * the editor's trunk drop carries: `circuitTrunkBranchSlot` counts the rows of the whole stack, `branchStem` names a
 * riser (absent = the trunk's own stack, where slot 0 is the shared part). A device in a riser slot sits on that riser,
 * slot 0 of a riser being right after the split. Only offered for device symbols, each verified by a dry run.
 */
export function riserDeviceInsertionTargets(panelId: string, circuit: Circuit): DropTarget[] {
  if (!hasOneWireRisers(circuit) || !canEditOneWireRisers(circuit)) return []
  const targets: DropTarget[] = []
  for (let stem = 0; stem <= getMaxStem(circuit); stem++) {
    const rows = getStemRootCount(circuit, stem)
    if (!rows) continue
    const offset = getRootRowsBeforeStem(circuit, stem)
    for (let local = 0; local <= rows; local++) {
      targets.push({ type: 'circuit', panelId, circuitId: circuit.id, circuitTrunkSegmentIndex: 0, circuitTrunkBranchSlot: offset + local, ...(stem > 0 ? { branchStem: stem } : {}) })
    }
  }
  return targets
}
