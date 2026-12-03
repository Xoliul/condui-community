import type { ProjectV2 } from '@/types/projectV2'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getProjectElectricalPanels } from './electrical'
import { normalizeDeviceStems } from '@/lib/eendraad/trunkDeviceStems'

/**
 * Boundary healer: a circuit device whose `riserStem` names a riser that does not exist (a hand-edited or
 * truncated file) falls back to the shared part of the circuit, as if it had no riser. Idempotent; the schema
 * version is untouched.
 */
export function healDanglingRiserDeviceStems(project: ProjectV2): boolean {
  let changed = false
  for (const circuit of [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)) {
    if (circuit.trunkDevices?.some((device) => device.riserStem !== undefined) && normalizeDeviceStems(circuit)) changed = true
  }
  return changed
}

/** Cheap check for the load path: only documents that carry a `riserStem` at all are walked. */
export function hasRiserDeviceStems(project: ProjectV2): boolean {
  return [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)
    .some((circuit) => circuit.trunkDevices?.some((device) => device.riserStem !== undefined))
}
