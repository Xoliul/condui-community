/**
 * Changes to the whole backup line of an inverter without a changeover. Its first breaker owns the
 * circuit, so adding in front of it, moving it or deleting it hands that circuit to another one.
 */
import { findPanelById, walkPanels } from '@/lib/panel/panelTree'
import { retargetSupplyTapAnchors } from '@/lib/supplyTaps/healSupplyTaps'
import {
  getProjectElectricalPanels,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { reconcileDirectBackupRailFeed } from '@/lib/supplyAssembly/directBackupRailFeed'
import { findDirectConverterBackupProtection } from '@/lib/supplyAssembly/directConverterBackupUpgrade'
import type { Panel, PanelGridModuleRef, TrunkDevice } from '@/types/schema'
import {
  getConverterBackupChain,
  getConverterBackupLine,
  protectionFromBackupLineDevice,
} from './converterBackupChain'
import { pruneEendraadFrames } from './frameContent'
import {
  cleanupPanelGridSlotsForDevice,
  findPanelOwningProtection,
  panelGridModuleRefKey,
} from './projectElectricalDomain'

/** Keeps each physical module in its place while its reference changes kind. */
function renameModuleRefs(
  panels: Panel[],
  renames: ReadonlyArray<readonly [PanelGridModuleRef, PanelGridModuleRef]>
): void {
  const byKey = new Map(renames.map(([from, to]) => [panelGridModuleRefKey(from), to]))
  const renameKeys = (keys: string[] | undefined): string[] | undefined =>
    keys?.map((key) => {
      const next = byKey.get(key)
      return next ? panelGridModuleRefKey(next) : key
    })
  for (const panel of panels) {
    const grid = panel.gridView
    if (grid) {
      for (const slot of [...(grid.slots ?? []), ...(grid.supplyPanelSlots ?? [])]) {
        const next = byKey.get(panelGridModuleRefKey(slot.module))
        if (next) slot.module = { ...next }
      }
      if (grid.shownModuleKeys) grid.shownModuleKeys = renameKeys(grid.shownModuleKeys)
      if (grid.hiddenModuleKeys) grid.hiddenModuleKeys = renameKeys(grid.hiddenModuleKeys)
    }
    renameModuleRefs(panel.subPanels, renames)
  }
}

/**
 * Writes `line` (inverter outwards) to the backup output. Ids stay with their breakers; the circuit,
 * its code and the board it feeds go to whichever breaker is first. Returns false, changing
 * nothing, when the line would not start with a breaker.
 */
export function setConverterBackupLine(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  converterId: string,
  line: readonly TrunkDevice[]
): boolean {
  const panels = getProjectElectricalPanels(project)
  const panel = findPanelById(panels, panelId)
  const backup = findDirectConverterBackupProtection(project, panelId, converterId)
  const [first, ...others] = line
  if (!panel || !backup || first?.type !== 'protection') return false
  const { protection, circuit } = backup
  let rest = others
  if (first.id !== protection.id) {
    const owner = protectionFromBackupLineDevice(first)
    // A circuit code names the first breaker, so the two breakers trade labels.
    if (circuit.code && protection.label === circuit.code) {
      owner.label = circuit.code
      rest = rest.map((device) =>
        device.id === protection.id ? { ...device, label: first.label } : device
      )
    }
    owner.circuits = protection.circuits
    if (protection.subPanelId) owner.subPanelId = protection.subPanelId
    if (protection.busSectionId) owner.busSectionId = protection.busSectionId
    panel.protections.splice(panel.protections.indexOf(protection), 1, owner)
    const trunkRef = (id: string): PanelGridModuleRef => ({
      kind: 'trunkDevice',
      id,
      scope: 'circuit',
      circuitId: circuit.id,
    })
    const protectionRef = (id: string): PanelGridModuleRef => ({ kind: 'protection', id })
    // A cable between two breakers is stored by what stands at its start.
    for (const section of circuit.sectionWireOverrides ?? []) {
      if (section.fromElementId === first.id && section.fromElementType === 'endpoint')
        section.fromElementType = 'protection'
      else if (section.fromElementId === protection.id && section.fromElementType === 'protection')
        section.fromElementType = 'endpoint'
    }
    renameModuleRefs(panels, [
      [trunkRef(first.id), protectionRef(first.id)],
      ...(rest.some((device) => device.id === protection.id)
        ? [[protectionRef(protection.id), trunkRef(protection.id)] as const]
        : []),
    ])
  }
  const offChain = (circuit.trunkDevices ?? []).filter((device) => device.converterDcConnection)
  circuit.trunkDevices = [...rest, ...offChain].map((device, trunkPosition) => {
    const next = { ...device, trunkPosition }
    delete next.supplyPath
    return next
  })
  reconcileDirectBackupRailFeed(project, panelId)
  return true
}

/** The backup line a breaker or device stands on, whether it owns the circuit or follows. */
export function findConverterBackupLine(
  project: ProjectWithOptionalV2Electrical,
  deviceId: string
): { panelId: string; converterId: string; circuitId: string } | null {
  for (const panel of walkPanels(getProjectElectricalPanels(project))) {
    for (const protection of panel.protections) {
      for (const circuit of protection.circuits ?? []) {
        const converterId = circuit.supplySource?.converterId
        if (circuit.supplySource?.kind !== 'converter-backup' || !converterId) continue
        if (
          protection.id === deviceId ||
          getConverterBackupChain(circuit).some((device) => device.id === deviceId)
        ) {
          return { panelId: panel.id, converterId, circuitId: circuit.id }
        }
      }
    }
  }
  return null
}

/**
 * Moves a breaker or device to a gap of its own backup line (0 is beside the inverter). Returns
 * what it is afterwards, or null when the line does not allow it.
 */
export function moveOnConverterBackupLine(
  project: ProjectWithOptionalV2Electrical,
  deviceId: string,
  panelId: string,
  gap: number
): { kind: 'protection' | 'trunkDevice'; circuitId: string; changed: boolean } | null {
  const found = findConverterBackupLine(project, deviceId)
  if (!found || found.panelId !== panelId) return null
  const backup = findDirectConverterBackupProtection(project, panelId, found.converterId)
  if (!backup || backup.circuit.id !== found.circuitId) return null
  const line = getConverterBackupLine(backup)
  const from = line.findIndex((device) => device.id === deviceId)
  if (from < 0 || gap < 0 || gap > line.length) return null
  // The gap is counted with the moved device still on the line.
  const to = gap > from ? gap - 1 : gap
  const kind = (index: number) => (index === 0 ? ('protection' as const) : ('trunkDevice' as const))
  if (to === from) return { kind: kind(from), circuitId: found.circuitId, changed: false }
  const moved = line.filter((device) => device.id !== deviceId)
  moved.splice(to, 0, line[from]!)
  // Taps that leave the line after the moved breaker follow the one before it.
  const panel = findPanelById(getProjectElectricalPanels(project), panelId)!
  retargetSupplyTapAnchors(
    panel,
    line.map((device) => ({ ...device, supplyPath: 'backup-output' as const })),
    deviceId
  )
  if (!setConverterBackupLine(project, panelId, found.converterId, moved)) return null
  return { kind: kind(to), circuitId: found.circuitId, changed: true }
}

/**
 * Deletes the first breaker of a backup line that has another one behind it, which takes over the
 * circuit and its loads. Returns false when this protection is not such a breaker.
 */
export function removeConverterBackupLineOwner(
  project: ProjectWithOptionalV2Electrical,
  protectionId: string
): boolean {
  const panels = getProjectElectricalPanels(project)
  const panel = findPanelOwningProtection(panels, protectionId)
  const protection = panel?.protections.find((item) => item.id === protectionId)
  const circuit = protection?.circuits?.find(
    (item) => item.supplySource?.kind === 'converter-backup'
  )
  const converterId = circuit?.supplySource?.converterId
  if (!panel || !circuit || !converterId) return false
  const chain = getConverterBackupChain(circuit)
  const next = chain.find((device) => device.type === 'protection')
  if (!next) return false
  const line = [next, ...chain.filter((device) => device !== next)]
  if (!setConverterBackupLine(project, panel.id, converterId, line)) return false
  cleanupPanelGridSlotsForDevice(panels, { kind: 'protection', id: protectionId })
  pruneEendraadFrames(project as Parameters<typeof pruneEendraadFrames>[0], {
    removedMemberIds: [protectionId],
  })
  return true
}
