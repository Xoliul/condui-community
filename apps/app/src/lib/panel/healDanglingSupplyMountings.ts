import {
  getKnownSupplyDeviceIds,
  getRecordedSupplyDeviceMounting,
  setSupplyDeviceMounting,
} from '@/lib/panel/auxiliarySupplyEnclosures'
import { findPanelById } from '@/lib/panel/panelTree'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
  selectProjectAuxiliaryElectricalEnclosures,
  selectProjectSupplyAssemblies,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { supplyNodeReferencesDevice } from '@/lib/supplyAssembly/deviceReferences'

/**
 * Repairs recorded supply mountings so every device has a place on some panel canvas:
 * - one naming a board or enclosure that no longer exists is cleared (feed default applies);
 * - a board mounting held only by a legacy assembly node moves onto the device itself, which
 *   the slot repairs and the orphan checks read.
 */
export function healDanglingSupplyMountings(project: ProjectWithOptionalV2Electrical): boolean {
  const installation = getProjectElectricalInstallation(project)
  if (!installation) return false
  const panels = getProjectElectricalPanels(project)
  const enclosureIds = new Set(
    selectProjectAuxiliaryElectricalEnclosures(project).map((enclosure) => enclosure.id)
  )
  let changed = false
  for (const deviceId of getKnownSupplyDeviceIds(project)) {
    const mounting = getRecordedSupplyDeviceMounting(project, deviceId)
    const dangling =
      (mounting?.kind === 'panel' && !findPanelById(panels, mounting.panelId)) ||
      (mounting?.kind === 'auxiliary' && !enclosureIds.has(mounting.enclosureId))
    if (!dangling) {
      const carriesOwn = [
        ...(installation.mainSupply.supplyTrunkDevices ?? []),
        ...(installation.feedTopology?.sharedFeed.trunkDevices ?? []),
        ...(installation.feedTopology?.rootFeeds.flatMap((feed) => feed.trunkDevices ?? []) ?? []),
      ].some((device) => device.id === deviceId && device.panelMounting)
      if (mounting?.kind === 'panel' && !carriesOwn) {
        changed = setSupplyDeviceMounting(project, deviceId, mounting) || changed
      }
      continue
    }
    for (const device of [
      ...(installation.mainSupply.supplyTrunkDevices ?? []),
      ...(installation.feedTopology?.sharedFeed.trunkDevices ?? []),
      ...(installation.feedTopology?.rootFeeds.flatMap((feed) => feed.trunkDevices ?? []) ?? []),
    ]) {
      if (device.id === deviceId) delete device.panelMounting
    }
    for (const assembly of selectProjectSupplyAssemblies(project)) {
      for (const node of assembly.nodes) {
        if (supplyNodeReferencesDevice(node, deviceId)) delete node.mounting
      }
    }
    changed = true
  }
  return changed
}
