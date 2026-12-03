/** Preview of a drop on an inverter backup line that already carries its first protection. */
import {
  createConverterBackupChainDevice,
  getConverterBackupLine,
  insertIntoConverterBackupChain,
} from '@/lib/eendraad/converterBackupChain'
import {
  findConverterBackupLine,
  moveOnConverterBackupLine,
  setConverterBackupLine,
} from '@/lib/eendraad/converterBackupLine'
import { PROTECTION_SYMBOL_ID_TO_TYPE } from '@/lib/protectionKind'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
} from '@/lib/projectV2/electrical'
import { findDirectConverterBackupProtection } from '@/lib/supplyAssembly/directConverterBackupUpgrade'
import { getSupplyFeedDevicesForPanel } from '@/lib/feedTopology'
import type { SymbolMetadata } from '@/lib/symbols'
import { generateId } from '@/utils'
import type { DropTarget } from './findDropTarget'

type Project = Parameters<typeof findDirectConverterBackupProtection>[0] &
  Parameters<typeof createConverterBackupChainDevice>[0]

/**
 * Marks every breaker that gets another place on the line, so the preview draws each of them where
 * it will stand: one left unmarked would show as a gap.
 */
function markRearranged(
  before: ReadonlyArray<{ id: string }>,
  after: ReadonlyArray<{ id: string }>,
  changeSet: { createdProtectionIds: string[]; createdTrunkDeviceIds: string[] }
): void {
  after.forEach((device, index) => {
    if (before[index]?.id === device.id) return
    const ids = index === 0 ? changeSet.createdProtectionIds : changeSet.createdTrunkDeviceIds
    ids.push(device.id)
  })
}

/**
 * Adds the dropped protection to the chain of the (already cloned) project, as the commit does.
 * Returns false when there is no chain yet, so the drop creates its first protection instead.
 */
export function simulateConverterBackupChainDrop(
  project: Project,
  target: DropTarget,
  symbol: SymbolMetadata,
  changeSet: {
    affectedPanelIds: string[]
    affectedCircuitIds: string[]
    createdTrunkDeviceIds: string[]
    createdProtectionIds: string[]
  }
): boolean {
  const installation = getProjectElectricalInstallation(project)
  if (!installation || !target.panelId) return false
  const converter = getSupplyFeedDevicesForPanel(
    installation,
    getProjectElectricalPanels(project),
    target.panelId,
    'root'
  ).find((device) => device.supplyPath === 'converter-branch')
  const backup = converter
    ? findDirectConverterBackupProtection(project, target.panelId, converter.id)
    : null
  if (!backup) return false
  const device = createConverterBackupChainDevice(
    project,
    PROTECTION_SYMBOL_ID_TO_TYPE[symbol.id] ?? 'MCB',
    generateId()
  )
  const before = getConverterBackupLine(backup)
  const line = insertIntoConverterBackupChain(before, device, target.supplyDeviceInsertIndex)
  setConverterBackupLine(project, target.panelId, converter!.id, line)
  changeSet.affectedPanelIds.push(target.panelId)
  changeSet.affectedCircuitIds.push(backup.circuit.id)
  markRearranged(before, line, changeSet)
  return true
}

/** Preview of a breaker or device dragged to another gap of its backup line. */
export function simulateConverterBackupLineMove(
  project: Project,
  deviceId: string,
  target: DropTarget
) {
  if (!target.panelId || target.supplyDeviceInsertIndex == null) return null
  const found = findConverterBackupLine(project, deviceId)
  const lineNow = () => {
    const backup =
      found && findDirectConverterBackupProtection(project, found.panelId, found.converterId)
    return backup ? getConverterBackupLine(backup) : []
  }
  const before = lineNow()
  const moved = moveOnConverterBackupLine(
    project,
    deviceId,
    target.panelId,
    target.supplyDeviceInsertIndex
  )
  if (!moved?.changed) return null
  const changeSet = {
    project,
    affectedPanelIds: [target.panelId],
    affectedCircuitIds: [moved.circuitId],
    createdEndpointIds: [] as string[],
    createdProtectionIds: [] as string[],
    createdTrunkDeviceIds: [] as string[],
    movedTrunkDeviceIds: moved.kind === 'protection' ? [] : [deviceId],
    createdSupplyTrunkDeviceIds: [] as string[],
    createdGroundTrunkDeviceIds: [] as string[],
  }
  markRearranged(before, lineNow(), changeSet)
  return changeSet
}
