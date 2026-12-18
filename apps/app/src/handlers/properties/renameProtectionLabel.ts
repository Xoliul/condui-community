import { useProjectStore } from '@/stores/projectStore'
import { useUIStore } from '@/stores/uiStore'
import { isProtectionOnSupplyPanel } from '@/lib/panel/panelGridLayout'
import { getProjectElectricalInstallation } from '@/lib/projectV2/electrical'
import { editProperties, updateProtectionProperties } from './editProperties'

/** Selects a protection on the one-wire diagram, as a click on its symbol does. */
export function selectOneWireProtection(protectionId: string): void {
  useUIStore.getState().setSelection({ type: 'protection', ids: [protectionId] })
}

/**
 * Renames a protection from its label on the diagram, the way the properties panel does: with
 * automatic naming on, a typed name locks the circuit row as custom and an empty one returns it to
 * automatic; without automatic naming the label is simply set.
 */
export function renameProtectionLabel(protectionId: string, typed: string): void {
  const state = useProjectStore.getState()
  const protection = state.getProtectionById(protectionId)
  if (!protection) return
  const value = typed.trim()
  const circuits = (protection.circuits ?? []).map((circuit) => state.getCircuitById(circuit.id))
  const circuitIds = circuits.flatMap((circuit) => (circuit ? [circuit.id] : []))
  const installation = state.currentProject ? getProjectElectricalInstallation(state.currentProject) : undefined
  const automaticRow =
    !!installation?.eendraadAutomaticNaming &&
    circuitIds.length > 0 &&
    !isProtectionOnSupplyPanel(state.getPanelForProtection(protectionId), protectionId)
  const locked = circuits.some((circuit) => circuit?.eendraadManualCodeLock === true)

  if (!automaticRow && !locked) {
    if (value) void updateProtectionProperties(protectionId, { label: value })
    return
  }
  if (!value) {
    // An emptied name hands the row back to the automatic sequence.
    if (circuitIds.length > 0) {
      void editProperties({
        edits: [{ kind: 'circuit', ids: circuitIds, set: { eendraadManualCodeLock: undefined } }],
        refreshAutomaticNaming: true,
      })
    }
    return
  }
  void editProperties({
    edits: [{ kind: 'protection', ids: [protectionId], set: { label: value } }],
    ...(!locked && circuitIds[0] ? { actions: [{ kind: 'lockCircuitRowForCode' as const, circuitId: circuitIds[0] }] } : {}),
    refreshAutomaticNaming: true,
  })
}
