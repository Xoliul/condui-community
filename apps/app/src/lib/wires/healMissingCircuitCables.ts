import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import { getProjectElectricalInstallation, getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { getAllCircuits } from '@/lib/panel/panelTree'
import { createDefaultAcCircuitCable, resolveProjectDefaultCableKind } from './circuitWireDefaults'

/**
 * Some stored projects (inventory imports) hold circuits without a `cable` object, which layout and
 * wire derivation require. Supply the project's default cable. The fire class stays unset, so the
 * missing specification is still reported instead of invented.
 */
export function healMissingCircuitCables(project: ProjectWithOptionalV2Electrical): boolean {
  const kind = resolveProjectDefaultCableKind(getProjectElectricalInstallation(project) ?? undefined)
  let changed = false
  for (const panel of getProjectElectricalPanels(project)) {
    for (const circuit of getAllCircuits(panel)) {
      if (circuit.cable) continue
      const cable = createDefaultAcCircuitCable({ kind })
      delete cable.fireClass
      circuit.cable = cable
      changed = true
    }
  }
  return changed
}
