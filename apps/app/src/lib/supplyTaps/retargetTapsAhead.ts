import type { ProjectV2 } from '@/types/projectV2'
import type { TrunkDevice } from '@/types/schema'
import { findSupplyTapOwner } from './createSupplyTap'
import { getSupplyTapLegDevices, getSupplyTapLegOfDevice } from './legs'
import { getSupplyTapsPanel } from './virtualPanel'

/**
 * A device inserted on a supply leg goes upstream of the taps the user dropped it before. A tap sits
 * after the device before the insert point (or at the start of the leg), so those taps move to sit
 * after the new device. Taps that are anchored further down keep their place.
 */
export function retargetTapsAheadOfDevice(
  project: ProjectV2,
  ownerPanelId: string,
  feedDevices: readonly TrunkDevice[],
  device: TrunkDevice,
  tapIds: readonly string[]
): void {
  const leg = getSupplyTapLegOfDevice(device)
  const owner = findSupplyTapOwner(project, ownerPanelId)
  const board = owner ? getSupplyTapsPanel(owner.panel) : undefined
  if (!leg || !board) return
  const list = getSupplyTapLegDevices(feedDevices, leg)
  const previous = list[list.findIndex((candidate) => candidate.id === device.id) - 1]
  const ids = new Set(tapIds)
  for (const item of [...(board.protections ?? []), ...(board.circuits ?? [])]) {
    const anchor = item.supplyTap
    if (!anchor || !ids.has(item.id)) continue
    const sits = previous
      ? anchor.afterTrunkDeviceId === previous.id
      : anchor.afterTrunkDeviceId === undefined &&
        (anchor.leg === leg || (leg === 'grid-run' && (anchor.leg === 'changeover-grid' || anchor.leg === 'converter-input')))
    if (sits) item.supplyTap = { leg, afterTrunkDeviceId: device.id }
  }
}
