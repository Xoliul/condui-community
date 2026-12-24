import {
  isConverterGridLegPlacement,
  orderConverterGridLegDevicesFromConverter,
} from '@/lib/supplyAssembly/changeoverGridSource'
import type { TrunkDevice } from '@/types/schema'
import type { SupplyTapAnchor } from '@/types/supplySources'

export type SupplyTapLeg = SupplyTapAnchor['leg']

/**
 * The leg of the owner's supply grid side a root-feed trunk device sits on, or undefined when it
 * is not on a grid-side leg a tap can leave from (backup, DC and converter-branch devices).
 * Mirrors the supply layout: the serial run is the main grid wire, `changeover-grid` is the
 * changeover port-1 riser and `converter-grid` is the converter grid-input leg.
 */
export function getSupplyTapLegOfDevice(
  device: Pick<TrunkDevice, 'supplyPath'>
): SupplyTapLeg | undefined {
  switch (device.supplyPath) {
    case undefined:
    case 'serial':
      return 'grid-run'
    case 'changeover-grid':
      return 'changeover-grid'
    case 'converter-grid':
      return 'converter-input'
    // Only an inverter without a changeover takes taps here, see `getSupplyTapOwnerSupply`.
    case 'backup-output':
      return 'converter-backup'
    default:
      return undefined
  }
}

/** Devices of one grid-side leg, in supply order (source toward the load). */
export function getSupplyTapLegDevices(
  devices: readonly TrunkDevice[] | undefined,
  leg: SupplyTapLeg
): TrunkDevice[] {
  return (devices ?? []).filter((device) => getSupplyTapLegOfDevice(device) === leg)
}

/** Whether a device's stretch is stored from its load end toward the grid source. */
export function isSupplyTapStretchStoredReversed(
  device: Pick<TrunkDevice, 'supplyPath' | 'changeoverGridPlacement'>
): boolean {
  const leg = getSupplyTapLegOfDevice(device)
  return (
    leg === 'converter-input' ||
    (leg === 'changeover-grid' && device.changeoverGridPlacement !== 'input-leg')
  )
}

/**
 * The devices on the same stretch of wire as `deviceId`, from the grid source toward the load. This
 * is not always the stored order: a converter's input leg is stored from the inverter down, and the
 * grid wire after the converter T from the changeover end.
 */
export function getSupplyTapStretch(
  devices: readonly TrunkDevice[] | undefined,
  deviceId: string
): TrunkDevice[] {
  const device = devices?.find((entry) => entry.id === deviceId)
  const leg = device && getSupplyTapLegOfDevice(device)
  if (!device || !leg) return []
  const list = getSupplyTapLegDevices(devices, leg)
  if (leg === 'converter-input') {
    const onRiser = isConverterGridLegPlacement(device.converterGridPlacement)
    const group = list.filter(
      (entry) => isConverterGridLegPlacement(entry.converterGridPlacement) === onRiser
    )
    return onRiser
      ? orderConverterGridLegDevicesFromConverter(group.map((entry) => ({ device: entry })))
          .map((entry) => entry.device)
          .reverse()
      : group.reverse()
  }
  if (leg === 'changeover-grid') {
    const onRiser = device.changeoverGridPlacement === 'input-leg'
    const group = list.filter((entry) => (entry.changeoverGridPlacement === 'input-leg') === onRiser)
    return onRiser ? group : group.reverse()
  }
  return list
}

/**
 * Devices of one grid-side leg a tap may leave from, in supply order. On the grid run these are
 * the serial devices up to the source changeover: devices stored after it are on its load side,
 * where a tap would be fed from the backup, and devices handed off to the panel are not part of
 * the supply wire. The same holds behind an inverter with separate AC ports, whose later devices
 * stand on its output. Other legs list every device on that leg.
 */
export function getGridSideTapDevices(
  devices: readonly TrunkDevice[] | undefined,
  leg: SupplyTapLeg
): TrunkDevice[] {
  const all = devices ?? []
  const changeoverIndex = all.findIndex(
    (device) => device.type === 'changeover' || device.symbol === 'source_changeover'
  )
  const separateIndex = all.findIndex(
    (device) =>
      device.supplyPath === 'converter-branch' && device.converterAcConnection === 'separate'
  )
  // Where the grid run stops: at the changeover, or at an inverter that keeps its output apart.
  const gridEnd = changeoverIndex >= 0 ? changeoverIndex : separateIndex
  return all.filter(
    (device, index) =>
      getSupplyTapLegOfDevice(device) === leg &&
      !device.supplyPanelInput &&
      (leg !== 'grid-run' || gridEnd < 0 || index < gridEnd) &&
      // A changeover's backup output takes no taps.
      (leg !== 'converter-backup' || changeoverIndex < 0)
  )
}
