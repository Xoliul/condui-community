/**
 * The one index space of `TrunkDevice.trunkPosition` on a circuit that may have manual risers.
 *
 * A device sits on one stem: 0 is the trunk's own stack, k > 0 is riser k (`TrunkDevice.riserStem`, only written for k > 0). Its `trunkPosition` p counts the ROOT rows of its own stem in stored order
 * (fork legs and `dcBusId` branches never count): p = the device sits after that stem's p-th root row and feeds the
 * roots of its stem with stem-local index >= p. Stem 0 with p = 0 is the shared part under the split of the risers:
 * it feeds every stem. On riser k, p = 0 is on the riser right after the split, below its first row.
 *
 * On a circuit without root stems this is exactly the classic reading (p = number of root rows below the device),
 * so consumers keep their old arithmetic there and only switch to these helpers when `circuitHasRootStems`.
 */
import { getBranchParentEndpointId, isOneWireRootRow } from './parallelSwitching'
import type { Branch, Circuit, TrunkDevice } from '@/types/schema'
import { circuitHasRootStems } from '@/lib/wires/riserStems'

export { circuitHasRootStems }

type DeviceStem = Pick<TrunkDevice, 'trunkPosition' | 'riserStem'> & Partial<Pick<TrunkDevice, 'type' | 'converterDcConnection'>>
type Rows = Pick<Circuit, 'branches'>

/** Stem a device sits on: 0 is the trunk's own stack. `riserStem` is read here and nowhere else. */
export function getTrunkDeviceStem(device: DeviceStem): number {
  return device.riserStem ?? 0
}

export function getTrunkDevicePosition(device: Pick<TrunkDevice, 'trunkPosition'>): number {
  return device.trunkPosition ?? 0
}

/** The shared part: before the split of the risers, so it feeds every stem. A converter is never shared (it feeds its own stem only), nor is a device written `riserStem: 0` (the trunk's own rows only). */
export function isSharedTrunkDevice(device: DeviceStem): boolean {
  return getTrunkDeviceStem(device) === 0 && getTrunkDevicePosition(device) === 0 && device.type !== 'conversion' && device.riserStem !== 0
}


/** A device on one output of a trunk converter (protection, strip...): it belongs to its converter's chain, never to a stem's own devices. */
export const isConverterOutputDevice = (device: DeviceStem): boolean => !!device.converterDcConnection

/** A device that is not on the shared part (between rows, or on a riser): the file needs schema 2.6.0 with risers. */
export function isTrunkDeviceBeyondSharedPart(device: DeviceStem): boolean {
  return !isSharedTrunkDevice(device)
}

/** A circuit with root risers that carries a device outside the shared part. */
export function hasRiserCircuitMidTrunkDevice(circuit: Pick<Circuit, 'branches' | 'trunkDevices'>): boolean {
  return circuitHasRootStems(circuit) && !!circuit.trunkDevices?.some((device) => !isConverterOutputDevice(device) && isTrunkDeviceBeyondSharedPart(device))
}

const isRoot = (branch: Branch): boolean => isOneWireRootRow(branch) && !branch.dcBusId

/** Root rows of one stem in stored order (legs and DC rails excluded): the rows `trunkPosition` counts. */
export function getStemRootBranches(circuit: Rows, stem: number): Branch[] {
  return (circuit.branches ?? []).filter((branch) => isRoot(branch) && (branch.stem ?? 0) === stem)
}

export function getStemRootCount(circuit: Rows, stem: number): number {
  return getStemRootBranches(circuit, stem).length
}

export interface TrunkRowLocation {
  stem: number
  /** Index among the root rows of its stem. */
  index: number
}

/** Stem and stem-local index of every root row, and of every leg through its root (legs sit on their root's row). */
export function getTrunkRowLocations(circuit: Rows): Map<string, TrunkRowLocation> {
  const branches = circuit.branches ?? []
  const result = new Map<string, TrunkRowLocation>()
  const counts = new Map<number, number>()
  for (const branch of branches) {
    if (!isRoot(branch)) continue
    const stem = branch.stem ?? 0
    const index = counts.get(stem) ?? 0
    counts.set(stem, index + 1)
    result.set(branch.id, { stem, index })
  }
  const owner = new Map(branches.flatMap((branch) => branch.endpointIds.map((id) => [id, branch] as const)))
  for (const branch of branches) {
    if (result.has(branch.id) || isOneWireRootRow(branch)) continue
    const seen = new Set<string>()
    let cursor: Branch | undefined = branch
    while (cursor && !isOneWireRootRow(cursor) && !seen.has(cursor.id)) {
      seen.add(cursor.id)
      const parent = getBranchParentEndpointId(cursor)
      cursor = parent ? owner.get(parent) : undefined
    }
    const location = cursor && isOneWireRootRow(cursor) ? result.get(cursor.id) : undefined
    if (location) result.set(branch.id, location)
  }
  return result
}

/** Does `device` sit upstream of a row at (`stem`, `index`)? Shared devices feed every stem. */
export function trunkDeviceFeedsRow(device: DeviceStem, row: TrunkRowLocation): boolean {
  if (isConverterOutputDevice(device)) return false
  if (isSharedTrunkDevice(device)) return true
  return getTrunkDeviceStem(device) === row.stem && getTrunkDevicePosition(device) <= row.index
}

/** The devices upstream of the row at `branchId` (all of them when the row is unknown). */
export function getTrunkDevicesFeedingBranch(circuit: Pick<Circuit, 'branches' | 'trunkDevices'>, branchId: string): TrunkDevice[] {
  const location = getTrunkRowLocations(circuit).get(branchId)
  return (circuit.trunkDevices ?? []).filter((device) => !location || trunkDeviceFeedsRow(device, location))
}

/**
 * `(device, branchIndex)` => does the device feed `circuit.branches[branchIndex]`. Without root stems it is the classic
 * `trunkPosition <= branchIndex`, so existing circuits keep their exact arithmetic; with stems the index is mapped to
 * the row's stem-local index.
 */
export function createTrunkFeedResolver(circuit: Rows): (device: TrunkDevice, branchIndex: number) => boolean {
  if (!circuitHasRootStems(circuit)) return (device, branchIndex) => getTrunkDevicePosition(device) <= branchIndex
  const locations = getTrunkRowLocations(circuit)
  const branches = circuit.branches ?? []
  return (device, branchIndex) => {
    const location = locations.get(branches[branchIndex]?.id ?? '')
    return location ? trunkDeviceFeedsRow(device, location) : isSharedTrunkDevice(device)
  }
}

/** The root row directly above a device (the row p-1 of its stem); undefined on the shared part. */
export function getRowAboveDevice(circuit: Rows, device: DeviceStem): Branch | undefined {
  const position = getTrunkDevicePosition(device)
  return position > 0 ? getStemRootBranches(circuit, getTrunkDeviceStem(device))[position - 1] : undefined
}

/** The root row directly after a device on its stem (the row p), undefined when the device is the last on it. */
export function getRowBelowDevice(circuit: Rows, device: DeviceStem): Branch | undefined {
  return getStemRootBranches(circuit, getTrunkDeviceStem(device))[getTrunkDevicePosition(device)]
}

/** Clamp a position to the rows of its stem: a device never sits beyond the last row of its stem. */
export function clampTrunkPositionToStem(circuit: Rows, stem: number, position: number): number {
  return Math.max(0, Math.min(position, getStemRootCount(circuit, stem)))
}

/** Layout rows of one stem: root rows (no legs) whose stem matches; `stemOf` reads it from a layout row. */
export function filterStemLayoutRoots<T extends { forkFrom?: unknown; parallelTo?: unknown }>(rows: readonly T[], stem: number, stemOf: (row: T) => number): T[] {
  return rows.filter((row) => !row.forkFrom && !row.parallelTo && stemOf(row) === stem)
}

/** Root rows of the stems below `stem`: the offset of a stem in the single-stack numbering of drop slots. */
export function getRootRowsBeforeStem(circuit: Rows, stem: number): number {
  return (circuit.branches ?? []).filter((branch) => isRoot(branch) && (branch.stem ?? 0) < stem).length
}

/** Order along a feed: the shared part first, then devices by position (array order breaks ties). */
export function compareTrunkDevicesAlongFeed(left: DeviceStem, right: DeviceStem, converterAware = false): number {
  // Without risers every device at position 0 is one stack in array order; with them a converter is not on the shared part.
  const shared = converterAware ? isSharedTrunkDevice : (device: DeviceStem) => getTrunkDeviceStem(device) === 0 && getTrunkDevicePosition(device) === 0
  return Number(shared(right)) - Number(shared(left)) || getTrunkDevicePosition(left) - getTrunkDevicePosition(right)
}

/** The devices a stem's cable passes, source first: the shared part, then the devices of the stem itself. */
export function getTrunkDevicePath(circuit: Pick<Circuit, 'trunkDevices'> & Partial<Rows>, stem: number): TrunkDevice[] {
  const aware = circuitHasRootStems({ branches: circuit.branches })
  return (circuit.trunkDevices ?? []).map((device, order) => ({ device, order }))
    .filter(({ device }) => !isConverterOutputDevice(device) && (isSharedTrunkDevice(device) || getTrunkDeviceStem(device) === stem))
    .sort((a, b) => compareTrunkDevicesAlongFeed(a.device, b.device, aware) || a.order - b.order).map(({ device }) => device)
}

/** Stems with devices: always includes the trunk's own stack, so a path exists for it. */
export function getTrunkDeviceStems(circuit: Pick<Circuit, 'trunkDevices'>): number[] {
  return [...new Set([0, ...(circuit.trunkDevices ?? []).filter((device) => !isConverterOutputDevice(device)).map(getTrunkDeviceStem)])].sort((a, b) => a - b)
}

/** Devices whose riser does not exist (no root row of that stem): they fall back to the shared part. Returns whether it changed anything. */
export function normalizeDeviceStems(circuit: Pick<Circuit, 'branches' | 'trunkDevices'>): boolean {
  let changed = false
  const present = new Set((circuit.branches ?? []).filter(isRoot).map((branch) => branch.stem ?? 0))
  for (const device of circuit.trunkDevices ?? []) {
    if (isConverterOutputDevice(device)) continue
    if (device.riserStem === undefined || (device.riserStem > 0 && present.has(device.riserStem)) || (device.riserStem === 0 && present.size > 1)) continue
    delete device.riserStem
    device.trunkPosition = 0
    changed = true
  }
  return changed
}

/** Moves the devices of renumbered stems along: `mapping` is old stem -> new stem (0 clears the field). */
export function remapDeviceStems(circuit: Pick<Circuit, 'trunkDevices'>, mapping: ReadonlyMap<number, number>): void {
  for (const device of circuit.trunkDevices ?? []) {
    const stem = getTrunkDeviceStem(device)
    const next = mapping.get(stem)
    if (stem === 0 || next === undefined || next === stem) continue
    if (next > 0) device.riserStem = next
    else delete device.riserStem
  }
}

/**
 * The devices at position 0 of a stem, bottom to top. On a circuit with risers a converter stands above the other
 * devices of its stem (the rows, or its DC outputs, rise from it); otherwise this is the array order.
 */
export function getPositionZeroStack(circuit: Pick<Circuit, 'branches'> & { trunkDevices?: readonly TrunkDevice[] }, stem: number): TrunkDevice[] {
  const stack = (circuit.trunkDevices ?? []).filter((device) => device.trunkPosition === 0 && getTrunkDeviceStem(device) === stem)
  return circuitHasRootStems(circuit) ? [...stack.filter((device) => device.type !== 'conversion'), ...stack.filter((device) => device.type === 'conversion')] : stack
}
