import { getCircuitBranches } from '@/lib/layout/endpointChains'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import type { Circuit, TrunkDevice } from '@/types/schema'
import { getTrunkSwitchSlotPosition } from './trunkSlotPosition'

/**
 * Switching devices that may sit in series on an ordinary circuit trunk, where
 * they switch every branch downstream. The plain switch, twilight contact and
 * relay qualify; staircase, changeover, dimmer, pull switches and pushbuttons are
 * branch-only because their meaning depends on the branch they control.
 */
const CIRCUIT_TRUNK_SWITCH_SYMBOLS = new Set(['switch', 'relay', 'light_sensor'])

export function isCircuitTrunkSwitchSymbol(symbolId: string): boolean {
  return CIRCUIT_TRUNK_SWITCH_SYMBOLS.has(symbolId)
}

const CIRCUIT_TRUNK_DEVICE_SYMBOLS = new Set([...CIRCUIT_TRUNK_SWITCH_SYMBOLS, 'energy_meter', 'terminal_strip', 'junction_box', 'junction_panel'])

/** Symbols that sit in series on a circuit trunk, in the gap between two rows (the switches, meter, strip, junction box and panel). */
export function isCircuitTrunkDeviceSymbol(symbolId: string): boolean {
  return CIRCUIT_TRUNK_DEVICE_SYMBOLS.has(symbolId)
}

/**
 * Ordinary final circuits accept a trunk switch, including empty ones (the
 * branches it switches may follow later). Feeder, nested-bus and
 * converter-backup circuits are supply paths.
 */
export function circuitAcceptsTrunkSwitch(circuit: Circuit | undefined): boolean {
  if (!circuit || circuit.code === 'PANEL' || circuit.supplySource) return false
  return (circuit.subCircuitIds?.length ?? 0) === 0
}

/** Whether the circuit already draws endpoint branches above its trunk. */
export function circuitHasBranchContent(circuit: Circuit | undefined): boolean {
  return !!circuit && getCircuitBranches(circuit).some((branch) => branch.length > 0)
}

/**
 * A drop low on the vertical trunk wire places the switch on the trunk. The
 * nest zone at the top of the trunk (`insertAfterCircuitContent`) keeps
 * starting a new branch, as do branch, rail and converter-output targets.
 */
export function isCircuitTrunkSwitchDropTarget(target: DropTarget): boolean {
  return (
    target.type === 'circuit' &&
    !!target.circuitId &&
    // Any branch context, including an empty branch (`[]`), starts a branch.
    target.branchEndpoints === undefined &&
    !target.branchId &&
    !target.dcBusId &&
    !target.converterDcConnection &&
    typeof target.circuitTrunkSegmentIndex === 'number' &&
    target.insertAfterCircuitContent !== true &&
    typeof target.secondaryBusInsertIndex !== 'number'
  )
}

/**
 * A trunk switch switches every branch above it, so it lands in the branch gap under the
 * pointer. Trunk wire segments only split at existing trunk devices, so `fallback` (the
 * segment-derived position) cannot reach a gap between branches.
 */
export function getCircuitTrunkSwitchPositionForDrop(target: DropTarget, fallback: number, circuit?: Pick<Circuit, 'branches'>): number {
  // Risers: a gap on the trunk's own stack takes the switch between its rows; a riser's gap leaves it on the shared part.
  return typeof target.circuitTrunkBranchSlot === 'number' && target.insertAfterCircuitContent !== true
    ? circuit ? getTrunkSwitchSlotPosition(circuit, target) : target.circuitTrunkBranchSlot
    : fallback
}

export function createCircuitTrunkSwitchDevice(
  symbolId: string,
  id: string,
  trunkPosition: number
): TrunkDevice {
  if (symbolId === 'relay') {
    return { id, type: 'relay', symbol: 'relay', label: '', trunkPosition }
  }
  if (symbolId === 'light_sensor') {
    return { id, type: 'switch', symbol: 'light_sensor', label: '', trunkPosition }
  }
  // Start with two poles; the user can choose the poles for the actual control function.
  return {
    id,
    type: 'switch',
    symbol: 'switch',
    label: '',
    poles: 2,
    polesConfig: '2P',
    trunkPosition,
  }
}
