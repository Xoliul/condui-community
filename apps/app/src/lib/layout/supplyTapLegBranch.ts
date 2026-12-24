/**
 * Supply taps that leave the inverter's vertical grid-input leg (between a leg protection and the
 * inverter). Such a tap stands in a column beside the leg like any other tap, but leaves the leg
 * sideways instead of rising from the grid line: the leg is lengthened until the column fits
 * between the converter row and the branch point. Canonical (pre-mirror) space, y grows downward.
 */
import type { TrunkDevice } from '@/types/schema'
import {
  isConverterGridLegPlacement,
  orderConverterGridLegDevicesFromConverter,
} from '@/lib/supplyAssembly/changeoverGridSource'
import { getVerticalSupplySideLabelHalfHeight } from './bottomUpSupplyGeometry'
import { getParkedCoilsRise } from './clampParkedCoils'
import { SUPPLY_TAP_ROW_CLEARANCE, type SupplyTapMeasure } from './supplyTapLayout'

/** Clear wire between a leg device's labels and the branch point beside it. */
const BRANCH_MARGIN = 10
/** Leg wire left under a bare leg's branch, so a breaker can still be dropped upstream of the tap. */
const BARE_BRANCH_STUB = 56
/** Room a meter drawn on its branch needs above and below the branch wire. */
export const LONE_METER_HALF_HEIGHT = 26

const loneHalfHeight = (tap: SupplyTapMeasure) =>
  LONE_METER_HALF_HEIGHT + getParkedCoilsRise(tap.loneMeter!)

export const getLoneMeterHeight = loneHalfHeight

/**
 * Branch heights for the taps sharing one stretch of leg. Taps with a column of their own branch
 * together below the converter row; meters on their own sit on the branch, one under the other.
 */
function planBranches(taps: readonly SupplyTapMeasure[], upperY: number, floorY: number) {
  const columns = taps.filter((tap) => !tap.loneMeter)
  const meters = taps.filter((tap) => tap.loneMeter)
  const columnY = columns.length
    ? Math.max(upperY + SUPPLY_TAP_ROW_CLEARANCE + Math.max(...columns.map((tap) => tap.height)), floorY)
    : undefined
  let meterY = columnY ?? floorY
  const meterYs = meters.map((tap, index) => {
    const half = loneHalfHeight(tap)
    meterY = Math.max(
      upperY + half,
      floorY + half,
      meterY + (index > 0 || columnY != null ? LONE_METER_HALF_HEIGHT + half : 0)
    )
    return meterY
  })
  return {
    lowest: Math.max(columnY ?? floorY, ...meterYs),
    /** Set each tap's height, moved down by `drop` when the stretch has room to spare. */
    assign(branchY: Map<string, number>, drop = 0) {
      for (const tap of columns) branchY.set(tap.id, columnY! + drop)
      meters.forEach((tap, index) => branchY.set(tap.id, meterYs[index]! + drop))
    },
  }
}

interface LegPosition {
  device: TrunkDevice
  y: number
}

const isLegDevice = (device: TrunkDevice) =>
  device.supplyPath === 'converter-grid' &&
  isConverterGridLegPlacement(device.converterGridPlacement)

const isBareLegTap = (tap: SupplyTapMeasure) =>
  tap.anchor.leg === 'converter-input' &&
  !!tap.anchor.onLeg &&
  tap.anchor.afterTrunkDeviceId === undefined

/** A tap that is only a meter, leaving the inverter's leg. */
export const isLegMeterTap = (tap: SupplyTapMeasure, legDevices: readonly TrunkDevice[]) =>
  !!tap.loneMeter &&
  (isBareLegTap(tap) ||
    (tap.anchor.leg === 'converter-input' &&
      legDevices.some((device) => device.id === tap.anchor.afterTrunkDeviceId)))

/** Puts the taps that leave the leg last, so they take the columns nearest to it. */
export function orderSupplyTapsForLegBranch<T extends SupplyTapMeasure>(
  taps: readonly T[],
  devices: readonly TrunkDevice[]
): T[] {
  const legIds = orderConverterGridLegDevicesFromConverter(
    devices.filter(isLegDevice).map((device) => ({ device }))
  ).map((entry) => entry.device.id)
  const rank = (tap: T) => {
    if (tap.anchor.leg !== 'converter-input') return -1
    // Before any leg device: farthest from the inverter.
    if (isBareLegTap(tap)) return legIds.length
    return legIds.indexOf(tap.anchor.afterTrunkDeviceId ?? '')
  }
  // Grid-run columns keep their order; a branch nearer the inverter stands nearer the leg.
  return [...taps].sort((left, right) => {
    const a = rank(left)
    const b = rank(right)
    if (a < 0 || b < 0) return Math.sign(a) - Math.sign(b)
    return b - a
  })
}

/**
 * Makes room on the leg for its taps. Mutates the y of the leg devices and of whatever rides on the
 * grid lane, and returns the branch height per tap plus the shift of any other point on the leg.
 */
export function openSupplyTapLegBranches(input: {
  positions: LegPosition[]
  taps: readonly SupplyTapMeasure[]
  /** The converter row the leg hangs from. */
  upperY: number
  /** The grid lane the leg starts on. */
  lowerY: number
  /** The wire of an inline converter input tap, which carries devices of its own. */
  tapY?: number
}): { branchY: Map<string, number>; shiftAt: (y: number) => number } {
  const leg = input.positions.filter(({ device }) => isLegDevice(device)).sort((a, b) => a.y - b.y)
  const lane = input.positions.filter(
    (position) => !isLegDevice(position.device) && position.y >= input.lowerY - 0.5
  )
  const onTapWire = input.positions.filter(
    ({ device, y }) =>
      !isLegDevice(device) && input.tapY != null && y < input.lowerY - 0.5 && Math.abs(y - input.tapY) < 0.5
  )
  const branchY = new Map<string, number>()
  const pushed: { from: number; by: number }[] = []
  const shiftAt = (y: number) =>
    pushed.reduce((sum, step) => sum + (y >= step.from - 0.5 ? step.by : 0), 0)
  const originalY = leg.map((position) => position.y)

  leg.forEach((position, index) => {
    const taps = input.taps.filter(
      (tap) =>
        tap.anchor.leg === 'converter-input' &&
        tap.anchor.afterTrunkDeviceId === position.device.id
    )
    if (taps.length === 0) return
    const clearOf = (device: TrunkDevice) =>
      getVerticalSupplySideLabelHalfHeight(device) + BRANCH_MARGIN
    const previous = leg[index - 1]
    const plan = planBranches(taps, input.upperY, previous ? previous.y + clearOf(previous.device) : input.upperY)
    const by = Math.max(0, plan.lowest + clearOf(position.device) - position.y)
    if (by > 0) {
      pushed.push({ from: originalY[index]!, by })
      for (let below = index; below < leg.length; below++) leg[below]!.y += by
    }
    // Columns branch right above the device; meters may sit anywhere in the room above it.
    const spare = position.y - clearOf(position.device) - plan.lowest
    plan.assign(branchY, Math.max(0, spare))
  })

  // Taps before any leg device branch between the lowest thing on the leg and the grid wire.
  const bare = input.taps.filter(isBareLegTap)
  if (bare.length > 0) {
    const last = leg.at(-1)
    const floorY = Math.max(
      last ? last.y + getVerticalSupplySideLabelHalfHeight(last.device) + BRANCH_MARGIN : input.upperY,
      // An inline converter input tap leaves the leg on its own wire; stay on the grid side of it.
      input.tapY != null && input.tapY < input.lowerY - 0.5
        ? input.tapY + shiftAt(input.tapY) + BRANCH_MARGIN
        : input.upperY
    )
    const plan = planBranches(bare, input.upperY, floorY)
    const lowerY = input.lowerY + pushed.reduce((sum, step) => sum + step.by, 0)
    const by = Math.max(0, plan.lowest + BARE_BRANCH_STUB - lowerY)
    if (by > 0) pushed.push({ from: input.lowerY, by })
    const spare = lowerY + by - BARE_BRANCH_STUB - plan.lowest
    plan.assign(branchY, bare.every((tap) => tap.loneMeter) ? Math.max(0, spare) : 0)
  }

  const total = pushed.reduce((sum, step) => sum + step.by, 0)
  for (const position of lane) position.y += total
  if (input.tapY != null) for (const position of onTapWire) position.y += shiftAt(input.tapY)
  return { branchY, shiftAt }
}
