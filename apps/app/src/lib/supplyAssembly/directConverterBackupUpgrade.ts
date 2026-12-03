import { findPanelById } from '@/lib/panel/panelTree'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import type { Circuit, ProtectionDevice } from '@/types/schema'
import type { TrunkDevice } from '@/types/schema'
import {
  backupLineDeviceFromProtection,
  protectionFromBackupLineDevice,
} from '@/lib/eendraad/converterBackupChain'
import { getSupplyFeedDevicesForPanel } from '@/lib/feedTopology'
import { getSupplyTapsPanel } from '@/lib/supplyTaps/virtualPanel'
import { generateId } from '@/utils'
import {
  createDefaultAcCircuitCable,
  DEFAULT_AC_CIRCUIT_WIRE_LABEL_FLAGS,
} from '@/lib/wires/circuitWireDefaults'
import { getSupplyConverterAcPhaseAssignment } from './supplyConverterPhases'

export type DirectConverterBackupProtection = {
  protection: ProtectionDevice
  circuit: Circuit
}

/** Return the slot after the converter's contiguous AC-output device chain. */
export function getDirectConverterChangeoverInsertIndex(devices: TrunkDevice[]): number | null {
  const ordered = [...devices].sort((a, b) => (a.trunkPosition ?? 0) - (b.trunkPosition ?? 0))
  const converterIndex = ordered.findIndex((device) => device.supplyPath === 'converter-branch')
  if (converterIndex < 0) return null

  let insertIndex = converterIndex + 1
  while (
    insertIndex < ordered.length &&
    (ordered[insertIndex]!.supplyPath === undefined ||
      ordered[insertIndex]!.supplyPath === 'serial')
  ) {
    insertIndex += 1
  }
  return insertIndex
}

/** Devices that become the inverter-side input chain when the changeover is inserted. */
export function getDirectConverterOutputChainForChangeover(
  devices: TrunkDevice[],
  insertIndex: number | undefined
): TrunkDevice[] | null {
  const ordered = [...devices].sort((a, b) => (a.trunkPosition ?? 0) - (b.trunkPosition ?? 0))
  const preferredInsertIndex = getDirectConverterChangeoverInsertIndex(ordered)
  if (preferredInsertIndex === null || insertIndex !== preferredInsertIndex) return null
  const converterIndex = ordered.findIndex((device) => device.supplyPath === 'converter-branch')
  return ordered.slice(converterIndex + 1, preferredInsertIndex)
}

/**
 * The root feed position a changeover drop asks for. On the backup output a slot index is a place
 * in that output's own chain, not a position on the root feed.
 */
export function getChangeoverRequestedSlot(target: {
  type: string | null
  supplyDeviceInsertIndex?: number
}): number | undefined {
  return target.type === 'supplyConverterBackupWire' ? undefined : target.supplyDeviceInsertIndex
}

/**
 * In split-feed mode every visible grid-feed segment is an acceptable changeover drop target.
 * Normalize those forgiving targets back to the one electrically meaningful converter slot.
 */
export function resolveDirectConverterChangeoverInsertIndex(
  devices: TrunkDevice[],
  requestedInsertIndex: number | undefined,
  allowAnyGridFeedSegment: boolean
): number | null {
  const preferred = getDirectConverterChangeoverInsertIndex(devices)
  if (preferred === null) return null
  return allowAnyGridFeedSegment || requestedInsertIndex === preferred ? preferred : null
}

export function findDirectConverterBackupProtection(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  converterId: string
): DirectConverterBackupProtection | null {
  const panel = findPanelById(getProjectElectricalPanels(project), panelId)
  if (!panel) return null
  for (const protection of panel.protections) {
    const circuit = (protection.circuits ?? []).find(
      (candidate) =>
        candidate.supplySource?.kind === 'converter-backup' &&
        candidate.supplySource.converterId === converterId
    )
    if (circuit) return { protection, circuit }
  }
  return null
}

export function panelHasPopulatedDirectConverterBackup(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): boolean {
  const panels = getProjectElectricalPanels(project)
  const installation = getProjectElectricalInstallation(project)
  if (!installation) return false
  const converter = getSupplyFeedDevicesForPanel(installation, panels, panelId, 'root').find(
    (device) => device.supplyPath === 'converter-branch'
  )
  if (!converter) return false
  // Loads or taps on the backup line cannot move behind a changeover.
  const panel = findPanelById(panels, panelId)
  const taps = panel && getSupplyTapsPanel(panel)
  return (
    (findDirectConverterBackupProtection(project, panelId, converter.id)?.circuit.endpoints
      .length ?? 0) > 0 ||
    [...(taps?.protections ?? []), ...(taps?.circuits ?? [])].some(
      (item) => item.supplyTap?.leg === 'converter-backup'
    )
  )
}

/** Preserve an empty standalone backup protection when the converter gains a changeover. */
export function directConverterBackupProtectionToTrunkDevice(
  protection: ProtectionDevice
): TrunkDevice {
  return { ...backupLineDeviceFromProtection(protection), supplyPath: 'backup-output' }
}

/** Inline path, ordered from the converter backup port toward the future changeover port. */
export function directConverterBackupInlineDevicesToTrunkDevices(
  backup: DirectConverterBackupProtection
): TrunkDevice[] {
  const inlineDevices = [...(backup.circuit.trunkDevices ?? [])].sort(
    (a, b) => a.trunkPosition - b.trunkPosition
  )
  return [
    directConverterBackupProtectionToTrunkDevice(backup.protection),
    ...inlineDevices.map((device) => ({ ...device, supplyPath: 'backup-output' as const })),
  ].map((device, trunkPosition) => ({ ...device, trunkPosition }))
}

/** Rebuild the standalone inverter-backup circuit hidden inside a switched backup lane. */
export function restoreDirectConverterBackupProtectionFromTrunkDevices(
  project: ProjectWithOptionalV2Electrical,
  converter: TrunkDevice,
  devices: TrunkDevice[]
): DirectConverterBackupProtection | null {
  const ordered = [...devices].sort((a, b) => a.trunkPosition - b.trunkPosition)
  const source = ordered.find((device) => device.type === 'protection')
  if (!source) return null
  const installation = getProjectElectricalInstallation(project)
  const circuit: Circuit = {
    id: generateId(),
    code: source.label,
    kind: 'other',
    cable: createDefaultAcCircuitCable(),
    phaseAssignment: getSupplyConverterAcPhaseAssignment(
      converter,
      installation?.nominalVoltage.system ?? '1N~'
    ),
    supplySource: { kind: 'converter-backup', converterId: converter.id },
    endpoints: [],
    trunkDevices: ordered
      .filter((device) => device.id !== source.id)
      .map((device, trunkPosition) => {
        const restored = { ...device, trunkPosition }
        delete restored.supplyPath
        return restored
      }),
    ...DEFAULT_AC_CIRCUIT_WIRE_LABEL_FLAGS,
  }
  const protection: ProtectionDevice = {
    ...protectionFromBackupLineDevice(source),
    circuits: [circuit],
  }
  return { protection, circuit }
}
