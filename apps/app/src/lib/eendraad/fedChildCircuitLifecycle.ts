/**
 * What happens to subtrees fed from a module output when something else is deleted. The head protection and
 * everything behind it live in the panel that owns the parent circuit, so deleting the module, the parent circuit
 * or the parent's protection must take them along, and deleting a head takes the circuits behind it (a fed
 * RCD's MCBs included, they are not promoted to the main bus like the children of a board protection).
 */
import type { ProjectV2 } from '@/types/projectV2'
import type { Panel, ProtectionDevice } from '@/types/schema'
import { getEditableProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { walkPanels } from '@/lib/panel/panelTree'
import { collectFedHeadCircuitIds, getFedProtections, isFedProtection, validateFedAnchor } from '@/lib/eendraad/fedChildCircuit'
import { cleanupPanelGridSlotsForDevice } from '@/lib/eendraad/projectElectricalDomain'

/**
 * Removes the protections behind a fed head (not the head itself) and detaches the circuits nested behind its
 * own circuits. Returns the removed protection ids. The caller removes the head.
 */
export function removeFedSubtreeBehind(panel: Panel, head: ProtectionDevice): string[] {
  const subtree = collectFedHeadCircuitIds(panel, head)
  const behind = panel.protections.filter(
    (protection) =>
      protection.id !== head.id &&
      (protection.circuits ?? []).length > 0 &&
      (protection.circuits ?? []).every((circuit) => subtree.has(circuit.id))
  )
  const ids = new Set(behind.map((protection) => protection.id))
  panel.protections = panel.protections.filter((protection) => !ids.has(protection.id))
  for (const circuit of head.circuits ?? []) delete circuit.subCircuitIds
  return [...ids]
}

/** Heads whose module, circuit or horizontal drawing is gone: they have no output to hang on any more. */
function findOrphanHeads(project: ProjectV2): { panel: Panel; head: ProtectionDevice }[] {
  const orphans: { panel: Panel; head: ProtectionDevice }[] = []
  for (const panel of walkPanels(getEditableProjectElectricalPanels(project))) {
    for (const head of panel.protections) {
      if (!isFedProtection(head)) continue
      const validation = validateFedAnchor(project, head)
      if (!validation.ok && validation.problem !== 'duplicate_output_head' && validation.problem !== 'output_out_of_range')
        orphans.push({ panel, head })
    }
  }
  return orphans
}

/**
 * Removes fed subtrees that lost their output, repeatedly (a subtree can hold the module another subtree hangs on).
 * Returns whether anything was removed; the caller runs its usual dangling-record cleanup afterwards.
 */
export function pruneOrphanFedSubtrees(project: ProjectV2): boolean {
  let removedAny = false
  for (let guard = 0; guard < 16; guard += 1) {
    const orphans = findOrphanHeads(project)
    if (orphans.length === 0) break
    removedAny = true
    for (const { panel, head } of orphans) {
      const removed = [head.id, ...removeFedSubtreeBehind(panel, head)]
      panel.protections = panel.protections.filter((protection) => protection.id !== head.id)
      for (const id of removed) cleanupPanelGridSlotsForDevice(getEditableProjectElectricalPanels(project), { kind: 'protection', id })
    }
  }
  return removedAny
}

export const FED_MODULE_MOVE_MESSAGE =
  'A module with circuits on its outputs cannot be moved; delete or move those circuits first.'
export const FED_MODULE_VERTICAL_MESSAGE =
  'A module with circuits on its outputs stays horizontal; delete or move those circuits first.'
export const FED_MODULE_OUTPUTS_MESSAGE =
  'An output with a circuit of its own cannot be removed; delete or move that circuit first.'

/** Whether a protection with its own circuit hangs on an output of any of these module endpoints. */
export function modulesFeedFedCircuits(project: ProjectV2, moduleEndpointIds: Iterable<string>): boolean {
  const ids = new Set(moduleEndpointIds)
  if (ids.size === 0) return false
  return getFedProtections(project).some(({ protection }) => ids.has(protection.feedFrom.moduleEndpointId))
}

/** Highest output index that carries a fed head on this module, or -1. */
export function highestFedOutputIndex(project: ProjectV2, moduleEndpointId: string): number {
  return getFedProtections(project).reduce(
    (highest, { protection }) =>
      protection.feedFrom.moduleEndpointId === moduleEndpointId ? Math.max(highest, protection.feedFrom.outputIndex) : highest,
    -1
  )
}
