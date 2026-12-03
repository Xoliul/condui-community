/**
 * Taps off the backup output of an inverter without a changeover. That line is not part of the
 * root feed: its breakers belong to the converter-backup circuit. They join the owner's supply
 * devices here, marked as backup output, so taps can anchor after them like on a grid leg.
 */
import { getConverterBackupLine } from '@/lib/eendraad/converterBackupChain'
import type { Panel, TrunkDevice } from '@/types/schema'

export interface SupplyTapOwnerSupply {
  /** Root-feed devices, then the backup line (inverter outwards) marked as backup output. */
  devices: TrunkDevice[]
  /** The inverter whose backup line takes taps: shared AC ports and a drawn line. */
  backupConverter?: TrunkDevice
}

/** The breakers and devices on an inverter's backup line, inverter outwards. */
function findBackupLine(panel: Panel, converterId: string): TrunkDevice[] {
  for (const protection of panel.protections) {
    const circuit = protection.circuits?.find(
      (candidate) =>
        candidate.supplySource?.kind === 'converter-backup' &&
        candidate.supplySource.converterId === converterId
    )
    if (circuit) return getConverterBackupLine({ protection, circuit })
  }
  return []
}

/** Everything of a main panel's supply that a tap can be fed through; `feed` is its root feed. */
export function getSupplyTapOwnerSupply(
  owner: Panel,
  feed: readonly TrunkDevice[]
): SupplyTapOwnerSupply {
  const converter = feed.some((device) => device.symbol === 'source_changeover')
    ? undefined
    : feed.find((device) => device.supplyPath === 'converter-branch')
  if (!converter) return { devices: [...feed] }
  const line = findBackupLine(owner, converter.id).map(
    (device): TrunkDevice => ({ ...device, supplyPath: 'backup-output' })
  )
  // Without a breaker the line is only drawn on a split board, whose backup rail it feeds. With
  // separate AC ports the line is not drawn level all the way, so it takes no taps yet.
  const drawn =
    line.length > 0 ||
    ['normal', 'backup'].every((role) => owner.busSections?.some((section) => section.role === role))
  return {
    devices: [...feed, ...line],
    ...(drawn && converter.converterAcConnection !== 'separate'
      ? { backupConverter: converter }
      : {}),
  }
}
