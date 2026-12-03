/**
 * A split board fed straight from an inverter with shared AC ports carries its grid line on from the inverter's tee to
 * the grid rail's riser. Taps on that stretch are drawn there. A tap right at the tee has the same
 * feed on either side of it, so it is drawn on this one.
 */
import { getGridSideTapDevices } from '@/lib/supplyTaps/legs'
import type { Panel, TrunkDevice } from '@/types/schema'
import { LAYOUT_CONSTANTS } from './bottomUpLayoutConstants'
import {
  getSupplyTapDeviceHalfExtent,
  planSupplyTapRun,
  resolveTowardLowerGap,
  type SupplyTapMeasure,
  type SupplyTapRunItem,
  type SupplyTapRunPlan,
} from './supplyTapLayout'

/** Room a tap column keeps from the riser and from the inverter's tee. */
const END_HALF_EXTENT = LAYOUT_CONSTANTS.SYMBOL_SIZE / 2 + 24

/** The grid-run taps of a supply that are drawn between the inverter's tee and the grid riser. */
export function getBusSideSupplyTaps(
  panel: Pick<Panel, 'busSections'>,
  devices: readonly TrunkDevice[],
  converterIndex: number,
  taps: readonly SupplyTapMeasure[]
): SupplyTapMeasure[] {
  const split = ['normal', 'backup'].every((role) =>
    panel.busSections?.some((section) => section.role === role)
  )
  // With separate AC ports the line past the tee takes no drops yet, so taps stay source side.
  const separate = devices[converterIndex]?.converterAcConnection === 'separate'
  if (!split || separate || converterIndex < 0) return []
  const gridRun = getGridSideTapDevices(devices, 'grid-run')
  // The last device before the tee, or none: both name the node the tee stands on.
  const teeAnchor = gridRun.filter((device) => devices.indexOf(device) < converterIndex).at(-1)?.id
  return taps.filter((tap) => {
    if (tap.anchor.leg !== 'grid-run') return false
    const afterId = tap.anchor.afterTrunkDeviceId
    if (afterId === teeAnchor) return true
    return gridRun.some(
      (device) => device.id === afterId && devices.indexOf(device) > converterIndex
    )
  })
}

/**
 * Packs taps between a fixed lower end at `lowerBoundX` and an inverter's tee at `teeOffset`.
 * `items` stand on that run, lower end first, each named by the device a tap leaves after; a tap
 * after none of them leaves at the tee. Shifts are index-aligned with the items, the last one
 * belonging to the tee.
 */
export function planTeeTapRun(
  items: readonly SupplyTapRunItem[],
  teeOffset: number,
  taps: readonly SupplyTapMeasure[],
  lowerBoundX = 0
): SupplyTapRunPlan {
  const ids = items.map((item) => item.id)
  return planSupplyTapRun({
    items: [...items, { id: 'inverter-tee', x: teeOffset, half: END_HALF_EXTENT }],
    lowerBoundX,
    lowerBoundHalf: END_HALF_EXTENT,
    taps,
    gapByTapId: new Map(
      taps.map((tap) => [
        tap.id,
        ids.includes(tap.anchor.afterTrunkDeviceId ?? '')
          ? resolveTowardLowerGap(tap, ids)
          : ids.length,
      ])
    ),
    fromUpper: true,
  })
}

/** The same for the grid line; `laneDevices` stand on it, riser side first. */
export function planBusSideTapRun(
  laneDevices: readonly TrunkDevice[],
  teeOffset: number,
  taps: readonly SupplyTapMeasure[]
): SupplyTapRunPlan {
  return planTeeTapRun(
    laneDevices.map((device, index) => ({
      id: device.id,
      x: teeOffset - (laneDevices.length - index) * LAYOUT_CONSTANTS.SUPPLY_DEVICE_SPACING,
      half: getSupplyTapDeviceHalfExtent(device),
    })),
    teeOffset,
    taps
  )
}
