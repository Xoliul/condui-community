import type { TrunkDevice } from '@/types/schema'
import { panelGridModuleRefKey } from '@/lib/panel/panelGridModuleRef'
import { trunkDeviceCanAppearInPanelGrid } from '@/lib/eendraad/projectElectricalDomain'
import { resolveSupplyDeviceMounting } from '@/lib/panel/auxiliarySupplyEnclosures'
import { isInverterPanelDevice, isSupplyDeviceVisibleInPanel } from '@/lib/panel/supplyPanelVisibility'
import { findPanelById, walkPanels } from '@/lib/panel/panelTree'
import {
  getProjectElectricalPanels,
  selectProjectAuxiliaryElectricalEnclosures,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'

export type SupplyTrunkVisualPlacementMissingReason =
  | 'missingPanel'
  | 'missingAuxiliaryEnclosure'
  | 'wrongRootFeed'
  | 'panelMountingSlotMismatch'

function supplyTrunkModuleKey(deviceId: string): string {
  return panelGridModuleRefKey({ kind: 'trunkDevice', id: deviceId, scope: 'supply' })
}

/**
 * A hidden panel module is an explicit user visibility choice, not an orphan. The key is checked
 * across the panel tree because shared supply visibility is synchronized between occurrences.
 */
function isSupplyTrunkDeviceManuallyHidden(
  project: ProjectWithOptionalV2Electrical,
  deviceId: string
): boolean {
  const key = supplyTrunkModuleKey(deviceId)
  return [...walkPanels(getProjectElectricalPanels(project))].some((panel) =>
    panel.gridView?.hiddenModuleKeys?.includes(key)
  )
}

/**
 * Return a reason only when an eligible supply device has a mounting that the panel canvas cannot
 * reach. Unslotted root-panel devices and grid/auxiliary devices are auto-placed by the renderer.
 */
export function findSupplyTrunkVisualPlacementMissingReason(
  project: ProjectWithOptionalV2Electrical,
  device: TrunkDevice
): { reason: SupplyTrunkVisualPlacementMissingReason; panelId?: string } | undefined {
  if (!trunkDeviceCanAppearInPanelGrid(device)) return undefined
  if (isInverterPanelDevice(device) && !isSupplyDeviceVisibleInPanel(project, device.id))
    return undefined
  if (isSupplyTrunkDeviceManuallyHidden(project, device.id)) return undefined

  const mounting = resolveSupplyDeviceMounting(project, device.id)
  if (!mounting) return { reason: 'wrongRootFeed' }

  if (mounting.kind === 'grid') return undefined
  if (mounting.kind === 'auxiliary') {
    return selectProjectAuxiliaryElectricalEnclosures(project).some(
      (enclosure) => enclosure.id === mounting.enclosureId
    )
      ? undefined
      : { reason: 'missingAuxiliaryEnclosure' }
  }

  const targetPanel = findPanelById(getProjectElectricalPanels(project), mounting.panelId)
  if (!targetPanel) return { reason: 'missingPanel', panelId: mounting.panelId }

  const moduleKey = panelGridModuleRefKey({
    kind: 'trunkDevice',
    id: device.id,
    scope: 'supply',
  })
  const hasMainPanelSlot = targetPanel.gridView?.slots?.some(
    (slot) => panelGridModuleRefKey(slot.module) === moduleKey
  )
  const hasSupplyPanelSlot = targetPanel.gridView?.supplyPanelSlots?.some(
    (slot) => panelGridModuleRefKey(slot.module) === moduleKey
  )
  if (!hasMainPanelSlot && hasSupplyPanelSlot) {
    return { reason: 'panelMountingSlotMismatch', panelId: targetPanel.id }
  }

  // The panel selector includes mounted supply devices from every electrical feed.
  // Existing main and secondary enclosures can auto-place them without owning their input.
  return undefined
}
