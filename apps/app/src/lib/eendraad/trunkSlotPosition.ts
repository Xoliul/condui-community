/**
 * Where a trunk device dropped on a gap of a circuit with risers lands. The slot index of a circuit drawn in columns
 * counts the rows of the whole stack; a device position counts the rows of its own stem (`trunkDeviceStems.ts`). A
 * slot on the trunk's own stack maps to a position between its rows (slot 0 is the shared part); a slot on a riser
 * (`branchStem` k) puts the device on that riser, position 0 right after the split, below its first row. A riser
 * without a slot takes the device at position 0. Circuits without risers are untouched.
 */
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import type { Branch, Circuit, Endpoint, TrunkDevice } from '@/types/schema'
import { getTrunkDeviceStem } from './trunkDeviceStems'
import { initializeBranchesIfNeeded } from '@/lib/layout/endpointChains'
import { getMaxStem } from './oneWireRisers'
import { circuitHasRootStems } from '@/lib/wires/riserStems'
import { CIRCUIT_COLUMN_MAX_ROWS } from './columnRowLimit'
import { isRiserDeviceType, isRiserConverterSymbol } from './oneWireRiserDevices'
import { getRootRowsBeforeStem, getStemRootCount } from './trunkDeviceStems'

export interface RiserDropPlacement { riserStem?: number; trunkPosition: number }
type SlotTarget = {
  circuitTrunkBranchSlot?: number; branchStem?: number; insertAfterCircuitContent?: boolean
  /** A row, rail or converter output target is never a trunk slot. */
  branchEndpoints?: unknown; dcBusId?: unknown; converterDcConnection?: unknown
}

/**
 * The position a supported device takes at a trunk slot: on a plain circuit the slot is the position (the gap between
 * rows under the pointer); on a circuit with risers see above. Null leaves the classic segment-based behaviour.
 */
export function getRiserDropPlacement(
  circuit: Pick<Circuit, 'branches'>, device: Pick<TrunkDevice, 'type'> & Partial<Pick<TrunkDevice, 'symbol'>>, target: SlotTarget,
): RiserDropPlacement | null {
  if (device.type === 'conversion' && device.symbol && isRiserConverterSymbol(device.symbol)) {
    // A converter heads its own stem: always position 0 there, never between rows (its rows are its DC outputs).
    if (!circuitHasRootStems(circuit) || target.insertAfterCircuitContent || target.branchEndpoints !== undefined || target.dcBusId || target.converterDcConnection) return null
    const stem = target.branchStem ?? 0
    return stem > 0 ? { riserStem: stem, trunkPosition: 0 } : { trunkPosition: 0 }
  }
  if (!isRiserDeviceType(device) || target.insertAfterCircuitContent || target.branchEndpoints !== undefined || target.dcBusId || target.converterDcConnection) return null
  // An explicit stem 0 is the trunk's own cable above the split of a circuit whose trunk has its own converter: not the shared part.
  if (target.branchStem === 0 && !target.circuitTrunkBranchSlot && circuitHasRootStems(circuit) && getStemRootCount(circuit, 0) > 0) return { riserStem: 0, trunkPosition: 0 }
  if (!circuitHasRootStems(circuit)) {
    if (typeof target.circuitTrunkBranchSlot !== 'number') return null
    // A circuit long enough for automatic columns keeps its meters, strips and boxes below the rows: a device between rows would end the columns.
    const switching = device.type === 'switch' || device.type === 'relay'
    if (!switching && getStemRootCount(circuit, 0) > CIRCUIT_COLUMN_MAX_ROWS) return null
    return { trunkPosition: Math.max(0, target.circuitTrunkBranchSlot) }
  }
  const stem = target.branchStem ?? 0
  const rows = getStemRootCount(circuit, stem)
  const hasSlot = typeof target.circuitTrunkBranchSlot === 'number'
  if (rows === 0 || (!hasSlot && stem === 0)) return null
  const local = hasSlot ? target.circuitTrunkBranchSlot! - getRootRowsBeforeStem(circuit, stem) : 0
  const trunkPosition = Math.max(0, Math.min(local, rows))
  return stem > 0 ? { riserStem: stem, trunkPosition } : { trunkPosition }
}

/** Writes the placement onto `device` (clearing a riser it left); false when the target gives none. */
export function applyRiserDropPlacement(circuit: Pick<Circuit, 'branches'>, device: TrunkDevice, target: SlotTarget): boolean {
  const placement = getRiserDropPlacement(circuit, device, target)
  if (!placement) return false
  device.trunkPosition = placement.trunkPosition
  if (placement.riserStem !== undefined) device.riserStem = placement.riserStem
  else delete device.riserStem
  return true
}

/** The position of a switch moved to a slot: its riser placement when the circuit has risers, the slot itself otherwise. */
export function placeTrunkDeviceInSlot(circuit: Pick<Circuit, 'branches'>, device: TrunkDevice, target: SlotTarget): number {
  if (!applyRiserDropPlacement(circuit, device, target)) {
    delete device.riserStem
    device.trunkPosition = circuitHasRootStems(circuit) ? 0 : target.circuitTrunkBranchSlot ?? 0
  }
  return device.trunkPosition
}

/** The position of a switch dropped on a slot (see `applyRiserDropPlacement` for the riser it may also name). */
export function getTrunkSwitchSlotPosition(
  circuit: Pick<Circuit, 'branches'>, target: SlotTarget,
): number {
  return getRiserDropPlacement(circuit, { type: 'switch' }, target)?.trunkPosition ?? (circuitHasRootStems(circuit) ? 0 : target.circuitTrunkBranchSlot ?? 0)
}

/**
 * Positions after a device was inserted into `list` by a move (non-switch devices keep list order). A circuit with
 * risers never renumbers its devices by list index: that would turn the shared part into positions between rows, so
 * only the moved device is put on the shared part. A device that leaves its riser drops the field.
 */
export function renumberRelocatedTrunkDevices(
  circuit: Pick<Circuit, 'branches'>, list: TrunkDevice[], moved: TrunkDevice, stackOnly: boolean,
): void {
  delete moved.riserStem
  if (circuitHasRootStems(circuit)) {
    moved.trunkPosition = 0
    const order = new Map(list.map((device, index) => [device, index]))
    list.sort((a, b) => (a.trunkPosition ?? 0) - (b.trunkPosition ?? 0) || order.get(a)! - order.get(b)!)
  } else if (stackOnly) list.forEach((device) => { device.trunkPosition = 0 })
  else list.forEach((device, index) => { device.trunkPosition = index })
}

/** A converter, or an energy meter on a circuit whose risers carry converters, starts the next riser by itself. */
export function isConverterRiserStarter(circuit: Partial<Pick<Circuit, 'trunkDevices'>>, device: Pick<TrunkDevice, 'type'> & Partial<Pick<TrunkDevice, 'symbol'>>): boolean {
  if (device.type === 'conversion') return !!device.symbol && isRiserConverterSymbol(device.symbol)
  return device.type === 'energy_meter' && (circuit.trunkDevices ?? []).some((existing) => existing.type === 'conversion' && isRiserConverterSymbol(existing.symbol) && !existing.supplyPath && !existing.converterDcConnection)
}

/**
 * A converter dropped on the new-riser zone starts the next riser: an empty row on that riser, the converter heading it
 * (position 0 of the new stem). Returns the circuit's new branches, or null for any other drop; `device` is placed on the riser.
 */
export function startConverterRiser(
  circuit: Pick<Circuit, 'branches'> & Partial<Pick<Circuit, 'trunkDevices'>> & { endpoints: Endpoint[] }, device: TrunkDevice, target: { newRiser?: boolean }, newBranchId: string,
): Branch[] | null {
  if (!target.newRiser || !isConverterRiserStarter(circuit, device)) return null
  const next = getMaxStem(circuit) + 1
  device.riserStem = next
  device.trunkPosition = 0
  const branches: Branch[] = initializeBranchesIfNeeded(circuit)
  // A converter alone on the trunk keeps an empty row there, so its stem exists beside the new riser.
  const trunkRow: Branch[] = branches.some((branch) => isOneWireRootRow(branch) && (branch.stem ?? 0) === 0) ? [] : [{ id: `${newBranchId}-trunk`, label: '', endpointIds: [], keepEmpty: true }]
  return [...trunkRow, ...branches, { id: newBranchId, label: '', endpointIds: [], keepEmpty: true, stem: next }]
}

/**
 * A converter heads its stem, so a second one on the same stem (the trunk's own stack of a circuit without risers
 * included) cannot be placed: it would draw two converters on one cable. The new-riser box is the way to a second one.
 */
export function isConverterBlockedOnStem(
  circuit: Pick<Circuit, 'branches' | 'trunkDevices'>, device: Pick<TrunkDevice, 'type' | 'symbol'>, target: { newRiser?: boolean; branchStem?: number },
): boolean {
  if (target.newRiser || device.type !== 'conversion' || !isRiserConverterSymbol(device.symbol)) return false
  const stem = circuitHasRootStems(circuit) ? target.branchStem ?? 0 : 0
  return (circuit.trunkDevices ?? []).some((existing) => existing.type === 'conversion' && isRiserConverterSymbol(existing.symbol) &&
    !existing.supplyPath && !existing.converterDcConnection && getTrunkDeviceStem(existing) === stem)
}

/**
 * Where a new trunk device goes in a circuit's device list: after the last device of an equal or lower position, except
 * that a device on a converter's stem at position 0 goes before that converter (below it: a meter feeds the converter,
 * it never sits in the converter's DC part).
 */
export function insertTrunkDeviceInOrder(list: TrunkDevice[], device: TrunkDevice): void {
  const converter = !isRiserConverterSymbol(device.symbol) && list.findIndex((candidate) => isRiserConverterSymbol(candidate.symbol) &&
    getTrunkDeviceStem(candidate) === getTrunkDeviceStem(device) && (candidate.trunkPosition ?? 0) === (device.trunkPosition ?? 0))
  const greater = list.findIndex((candidate) => (candidate.trunkPosition ?? 0) > (device.trunkPosition ?? 0))
  const index = converter !== false && converter >= 0 ? converter : greater
  if (index >= 0) list.splice(index, 0, device)
  else list.push(device)
}

/** An energy meter on the new-riser zone of a circuit whose risers carry converters: a trunk device of the new riser, not a row. */
export function isNewRiserMeterDrop(circuit: Parameters<typeof isConverterRiserStarter>[0] | null | undefined, target: { newRiser?: boolean }): boolean {
  return !!circuit && target.newRiser === true && isConverterRiserStarter(circuit, { type: 'energy_meter' })
}
