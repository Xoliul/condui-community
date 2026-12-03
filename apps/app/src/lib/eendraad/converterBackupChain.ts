/**
 * The series chain on an inverter's backup output. Its first protection owns the converter-backup
 * circuit; every later one is a device of that circuit, in order from the inverter outwards. The
 * one-wire draws them all on the backup line, so a drop on that line adds to this chain.
 */
import type { Circuit, ProtectionDevice, ProtectionType, TrunkDevice } from '@/types/schema'
import {
  getDefaultTrunkDeviceProtectionProps,
  getVoltagePolesConfig,
} from '@/lib/protectionDefaults'
import { PROTECTION_SYMBOL_ID_TO_TYPE, protectionTypeToSymbolKey } from '@/lib/protectionKind'

/** A protection added to the chain, as both the commit and the preview create it. */
export function createConverterBackupChainDevice(
  project: Parameters<typeof getVoltagePolesConfig>[0],
  protectionType: ProtectionType,
  id: string
): TrunkDevice {
  const symbol =
    Object.entries(PROTECTION_SYMBOL_ID_TO_TYPE).find(
      ([, candidate]) => candidate === protectionType
    )?.[0] ?? 'mcb'
  return {
    id,
    type: 'protection',
    symbol: symbol as TrunkDevice['symbol'],
    label: '',
    trunkPosition: 0,
    protectionType,
    ...getDefaultTrunkDeviceProtectionProps(protectionType, getVoltagePolesConfig(project)),
  }
}

/** The circuit's chain devices, nearest the inverter first. */
export function getConverterBackupChain(circuit: Pick<Circuit, 'trunkDevices'>): TrunkDevice[] {
  return (circuit.trunkDevices ?? [])
    .filter((device) => !device.converterDcConnection)
    .sort((left, right) => left.trunkPosition - right.trunkPosition)
}

/** The breaker that owns the circuit, written as a device of the line behind it. */
export function backupLineDeviceFromProtection(protection: ProtectionDevice): TrunkDevice {
  const {
    type,
    panelMounting,
    circuits: _circuits,
    subPanelId: _subPanelId,
    busSectionId: _busSectionId,
    supplyTap: _supplyTap,
    directPanelFeeder: _directPanelFeeder,
    directDcBusFeeder: _directDcBusFeeder,
    directTrunkFeeder: _directTrunkFeeder,
    dcBusId: _dcBusId,
    ...shared
  } = protection
  return {
    ...shared,
    ...(panelMounting ? { panelMounting } : {}),
    type: 'protection',
    protectionType: type,
    symbol: protectionTypeToSymbolKey(type) ?? 'mcb',
    trunkPosition: 0,
  }
}

/** A line device turned into the breaker that owns the circuit. */
export function protectionFromBackupLineDevice(device: TrunkDevice): ProtectionDevice {
  const {
    type: _type,
    symbol: _symbol,
    trunkPosition: _trunkPosition,
    riserStem: _riserStem,
    supplyPath: _supplyPath,
    protectionType,
    panelMounting,
    placements: _placements,
    metadataCalloutOffset: _metadataCalloutOffset,
    ...shared
  } = device
  return {
    ...shared,
    ...(panelMounting && panelMounting.kind !== 'grid' ? { panelMounting } : {}),
    type: protectionType ?? 'MCB',
  }
}

/** The whole line from the inverter outwards: the owning breaker, then the circuit's chain. */
export function getConverterBackupLine({
  protection,
  circuit,
}: {
  protection: ProtectionDevice
  circuit: Pick<Circuit, 'trunkDevices'>
}): TrunkDevice[] {
  return [backupLineDeviceFromProtection(protection), ...getConverterBackupChain(circuit)].map(
    (device, trunkPosition) => ({ ...device, trunkPosition })
  )
}

/**
 * The circuit's devices with `device` placed after `index` chain devices (at the end without one),
 * renumbered in chain order.
 */
export function insertIntoConverterBackupChain(
  devices: readonly TrunkDevice[],
  device: TrunkDevice,
  index: number | undefined
): TrunkDevice[] {
  const others = devices
    .filter((candidate) => candidate.id !== device.id)
    .sort((left, right) => left.trunkPosition - right.trunkPosition)
  const at = Math.max(0, Math.min(index ?? others.length, others.length))
  return [...others.slice(0, at), device, ...others.slice(at)].map((candidate, trunkPosition) => ({
    ...candidate,
    trunkPosition,
  }))
}
