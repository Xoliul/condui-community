/**
 * Keeps taps on an inverter's backup line in step with that line after any change: a tap whose
 * anchor left the line moves to the nearest breaker before it, and taps leave with their inverter,
 * like the line's own loads. An edit that would only stop the line from taking taps is refused
 * (see `hasStrandedBackupTaps`), so it never removes them.
 */
import { produce } from 'immer'
import { deleteCircuitFromProject } from '@/lib/eendraad/circuitMutations'
import { walkPanels } from '@/lib/panel/panelTree'
import { deleteProtectionInProject } from '@/lib/projectMutations/storeActions'
import {
  getEditableProjectElectricalPanels,
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
} from '@/lib/projectV2/electrical'
import type { ProjectV2 } from '@/types/projectV2'
import type { Panel } from '@/types/schema'
import { getSupplyTapOwnerSupply } from './backupLine'
import { removeEmptySupplyTapsPanels } from './pruneSupplyTaps'
import { getSupplyTapsPanel } from './virtualPanel'

function backupTapsOf(owner: Panel) {
  const board = getSupplyTapsPanel(owner)
  return [...(board?.protections ?? []), ...(board?.circuits ?? [])].filter(
    (item) => item.supplyTap?.leg === 'converter-backup'
  )
}

function supplyOf(project: ProjectV2, ownerId: string) {
  const owner = [...walkPanels(getProjectElectricalPanels(project))].find(
    (panel) => panel.id === ownerId
  )
  const feed = getProjectElectricalInstallation(project)?.feedTopology?.rootFeeds?.find(
    (entry) => entry.panelId === ownerId
  )
  return owner ? getSupplyTapOwnerSupply(owner, feed?.trunkDevices ?? []) : null
}

const lineIds = (supply: ReturnType<typeof supplyOf>) =>
  (supply?.devices ?? [])
    .filter((device) => device.supplyPath === 'backup-output')
    .map((device) => device.id)

export function followBackupLineTaps(base: ProjectV2, next: ProjectV2): ProjectV2 {
  const owners = [...walkPanels(getProjectElectricalPanels(next))].filter(
    (panel) => backupTapsOf(panel).length > 0
  )
  const stale = owners.filter((owner) => {
    const supply = supplyOf(next, owner.id)
    const ids = lineIds(supply)
    return (
      !supply?.backupConverter ||
      backupTapsOf(owner).some((item) => {
        const after = item.supplyTap!.afterTrunkDeviceId
        return after !== undefined && !ids.includes(after)
      })
    )
  })
  if (stale.length === 0) return next
  return produce(next, (draft) => {
    const project = draft as ProjectV2
    for (const { id } of stale) {
      const owner = [...walkPanels(getEditableProjectElectricalPanels(project))].find(
        (panel) => panel.id === id
      )
      if (!owner) continue
      const supply = supplyOf(project, id)
      const before = supplyOf(base, id)
      if (!supply?.backupConverter) {
        // A tap that was already off a missing line is left for loading to repair, and one whose
        // inverter remains is left for the refusal.
        const inverterId = before?.backupConverter?.id
        if (!inverterId || supply?.devices.some((device) => device.id === inverterId)) continue
        for (const item of backupTapsOf(owner)) {
          if ('type' in item) deleteProtectionInProject(project, item.id)
          else deleteCircuitFromProject(project, item.id)
        }
        continue
      }
      const ids = lineIds(supply)
      const previous = lineIds(before)
      for (const item of backupTapsOf(owner)) {
        const anchor = item.supplyTap!
        const after = anchor.afterTrunkDeviceId
        if (after === undefined || ids.includes(after)) continue
        const survivor = previous
          .slice(0, Math.max(0, previous.indexOf(after)))
          .reverse()
          .find((candidate) => ids.includes(candidate))
        if (survivor) anchor.afterTrunkDeviceId = survivor
        else delete anchor.afterTrunkDeviceId
      }
    }
    removeEmptySupplyTapsPanels(project)
  })
}

/** Whether a change leaves taps on a backup line that stopped taking them while its inverter stays. */
export function hasStrandedBackupTaps(base: ProjectV2, next: ProjectV2): boolean {
  return [...walkPanels(getProjectElectricalPanels(next))].some(
    (owner) =>
      backupTapsOf(owner).length > 0 &&
      !supplyOf(next, owner.id)?.backupConverter &&
      !!supplyOf(base, owner.id)?.backupConverter
  )
}
