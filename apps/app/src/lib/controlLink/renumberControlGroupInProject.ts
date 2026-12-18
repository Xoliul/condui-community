import { findEndpointById } from '@/lib/eendraad/projectElectricalDomain'
import { applyExtraElectricalPropertyEdit } from '@/lib/properties/extraElectricalProperties'
import { updateEndpointInProject } from '@/lib/projectMutations/storeActions'
import { getEditableProjectElectricalPanels } from '@/lib/projectV2/electrical'
import type { EntityRef } from '@/lib/commands/project/types'
import type { ControlSystem, Endpoint } from '@/types/schema'
import type { ProjectV2 } from '@/types/projectV2'
import { buildAddressTable } from './addressTable'
import { addressingEdits, planGroupRenumber } from './controlGroupChanges'

export function renumberControlGroupInProject(
  project: ProjectV2,
  system: ControlSystem,
  from: string,
  to: string,
): EntityRef[] {
  const panels = getEditableProjectElectricalPanels(project)
  const endpointOf = (id: string) => {
    for (const panel of panels) {
      const found = findEndpointById(panel, id)
      if (found) return found.endpoint
    }
    return undefined
  }
  const plan = planGroupRenumber(buildAddressTable(panels), project.project.controlGroupNames, system, from, to)
  const edits = addressingEdits(plan.changes, endpointOf)
  const names = { ...project.project.controlGroupNames, [system]: plan.names }
  if (Object.keys(plan.names).length === 0) delete names[system]
  if (Object.keys(names).length === 0) delete project.project.controlGroupNames
  else project.project.controlGroupNames = names
  const changed: EntityRef[] = []
  for (const edit of edits) {
    if (edit.kind === 'domoticaOutputWire') {
      changed.push(...applyExtraElectricalPropertyEdit(project, edit))
      continue
    }
    if (updateEndpointInProject(project, edit.ids[0]!, edit.set as Partial<Endpoint>).changed) {
      changed.push({ kind: 'endpoint', id: edit.ids[0]! })
    }
  }
  return changed
}
