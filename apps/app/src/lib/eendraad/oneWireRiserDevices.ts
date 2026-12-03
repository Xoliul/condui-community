import type { Circuit, TrunkDevice } from '@/types/schema'

/**
 * Trunk devices that may share a trunk with risers: on the shared part between the breaker and the split
 * (`trunkPosition` 0, so they measure or switch every riser) or between the rows of the trunk's own stack (a position
 * counts the root rows of its stem, see `trunkDeviceStems.ts`). Domain converters, inline protections, changeovers
 * and DC rails are not supported.
 */
const RISER_TRUNK_DEVICE_TYPES: ReadonlySet<TrunkDevice['type']> = new Set([
  'energy_meter', 'terminal_strip', 'junction_box', 'junction_panel', 'switch', 'relay',
])

export function isRiserDeviceType(device: Pick<TrunkDevice, 'type'>): boolean {
  return RISER_TRUNK_DEVICE_TYPES.has(device.type)
}

export function isRiserCompatibleTrunkDevice(device: TrunkDevice): boolean {
  return RISER_TRUNK_DEVICE_TYPES.has(device.type) && !device.supplyPath &&
    !device.converterDcConnection && !device.dcBusProps
}

/** Trunk-form converters that the model and the drawing accept on any stem of a riser circuit (one per stem). Commands place them on the stem a drop names (`getRiserDropPlacement`). */
const RISER_CONVERTER_SYMBOLS: ReadonlySet<string> = new Set(['inverter', 'rectifier', 'dc_dc_converter'])

export function isRiserConverterSymbol(symbol: string): boolean {
  return RISER_CONVERTER_SYMBOLS.has(symbol)
}

export function isRiserConverterDevice(device: TrunkDevice): boolean {
  return device.type === 'conversion' && RISER_CONVERTER_SYMBOLS.has(device.symbol) && !device.supplyPath && !device.converterDcConnection && !device.dcBusProps
}

/** What a loaded file may carry on a riser circuit: the devices commands create, plus a trunk converter per stem. */
export function isRiserModelDevice(device: TrunkDevice): boolean {
  return isRiserCompatibleTrunkDevice(device) || isRiserConverterDevice(device)
}

/** The model/drawing counterpart of `hasOnlyRiserCompatibleTrunkDevices`, which stays the gate for commands and hints. */
export function hasOnlyRiserModelDevices(circuit: Pick<Circuit, 'trunkDevices'>): boolean {
  return (circuit.trunkDevices ?? []).every(isRiserModelDevice)
}

/** True when every trunk device of the circuit may sit under the split of a riser circuit (also without devices). */
export function hasOnlyRiserCompatibleTrunkDevices(circuit: Pick<Circuit, 'trunkDevices'>): boolean {
  return (circuit.trunkDevices ?? []).every(isRiserCompatibleTrunkDevice)
}
