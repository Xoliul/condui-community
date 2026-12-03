/**
 * Room for taps on an inverter's backup line. Gaps that carry taps widen: the inverter moves away
 * from the outer end of the line, which stays where the line reaches its riser or its loads.
 */
import type { TrunkDevice } from '@/types/schema'
import { LAYOUT_CONSTANTS } from './bottomUpLayoutConstants'
import { planTeeTapRun } from './supplyTapBusSide'
import {
  getSupplyTapDeviceHalfExtent,
  type SupplyTapMeasure,
  type SupplyTapRunPlan,
} from './supplyTapLayout'

/** Space between the board's bus and the top of a tap rising towards it. */
const BUS_CLEARANCE = 24

/** The highest converter row that leaves room under the board's bus for the backup line's taps. */
export function getBackupTapSupplyY(mainBusY: number, taps: readonly SupplyTapMeasure[]): number {
  return mainBusY + Math.max(...taps.map((tap) => tap.height)) + BUS_CLEARANCE
}

export interface BackupTapRun {
  plan: SupplyTapRunPlan
  /** How far the inverter and the first breaker move outwards from the line's outer end. */
  teeShift: number
  ownerShift: number
  /** Per breaker behind the first, inverter outwards: its move relative to the first one. */
  chainOffsets: number[]
}

export function planBackupTapRun(input: {
  /** The line from the inverter outwards, the first breaker included. */
  line: readonly TrunkDevice[]
  /** The inverter's distance from the supply bend before any taps. */
  teeOffset: number
  /** The line ends in loads of its own, rather than at a riser. */
  endsInLoads: boolean
  taps: readonly SupplyTapMeasure[]
}): BackupTapRun {
  const { line, teeOffset, endsInLoads, taps } = input
  const spacing = LAYOUT_CONSTANTS.SUPPLY_DEVICE_SPACING
  const offsetOf = (index: number) =>
    teeOffset - LAYOUT_CONSTANTS.SUPPLY_DIRECT_CONVERTER_PROTECTION_SPACING - index * spacing
  const items = line
    .map((device, index) => ({
      id: device.id,
      x: offsetOf(index),
      half: getSupplyTapDeviceHalfExtent(device),
    }))
    .reverse()
  // Loads start at the outermost breaker; a line to a riser has the whole stretch to the bend.
  const lowerBoundX = endsInLoads ? offsetOf(Math.max(0, line.length - 1)) : 0
  const plan = planTeeTapRun(items, teeOffset, taps, lowerBoundX)
  // Shifts follow the items from the outer end; the inverter's is the last one.
  const shiftOf = (index: number) => plan.shifts[line.length - 1 - index] ?? 0
  const ownerShift = line.length ? shiftOf(0) : 0
  return {
    plan,
    teeShift: plan.shifts.at(-1) ?? 0,
    ownerShift,
    chainOffsets: line.slice(1).map((_, index) => shiftOf(index + 1) - ownerShift),
  }
}
