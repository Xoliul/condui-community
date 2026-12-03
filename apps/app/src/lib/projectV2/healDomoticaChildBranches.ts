import type { ProjectV2 } from '@/types/projectV2'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getProjectElectricalPanels } from './electrical'
import { findStrayDomoticaChildren, healDomoticaChildBranches } from '@/lib/eendraad/domoticaBranchMembership'

const listCircuits = (project: ProjectV2) =>
  [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)

/**
 * Boundary healer: earlier editors moved a symbol to another domotica module without moving it to
 * that module's branch. Idempotent; the schema version is untouched.
 */
export function healProjectDomoticaChildBranches(project: ProjectV2): void {
  for (const circuit of listCircuits(project)) healDomoticaChildBranches(circuit)
}

export function hasStrayDomoticaChildren(project: ProjectV2): boolean {
  return listCircuits(project).some((circuit) => findStrayDomoticaChildren(circuit).length > 0)
}
