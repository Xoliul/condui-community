/**
 * Project-wide visibility of the breaker and RCD captions (prototype). The flags are the ones the
 * protection inspector edits: `symbolLabelDisplay.visibility` on each device.
 */
import { walkPanels } from '@/lib/panel/panelTree'
import {
  getRawProtectionLabelParts,
  isProtectionLabelPartVisible,
  protectionLabelKeyAppliesToType,
  type ProtectionLabelKey,
} from '@/lib/protectionLabels'
import type { Panel, ProtectionDevice, TrunkDevice } from '@/types/schema'

export const PROTECTION_LABEL_KEYS = {
  rating: ['protectionCurrent'],
  rcd: ['protectionResidualCurrent', 'protectionResidualCurrentType'],
  curve: ['protectionCharacteristic'],
  poles: ['protectionPoles'],
  breakingCapacity: ['protectionShortCircuit'],
} as const satisfies Record<string, readonly ProtectionLabelKey[]>

export type ProtectionLabelKind = keyof typeof PROTECTION_LABEL_KEYS

type Device = {
  device: ProtectionDevice | TrunkDevice
  ref: { kind: 'protection' | 'trunkDevice'; id: string }
}

function protectionDevices(panels: Panel[]): Device[] {
  const devices: Device[] = []
  for (const panel of walkPanels(panels)) {
    for (const protection of panel.protections) {
      devices.push({ device: protection, ref: { kind: 'protection', id: protection.id } })
    }
    for (const circuit of [
      ...(panel.circuits ?? []),
      ...panel.protections.flatMap((protection) => protection.circuits ?? []),
    ]) {
      for (const device of circuit.trunkDevices ?? []) {
        if (device.protectionType) {
          devices.push({ device, ref: { kind: 'trunkDevice', id: device.id } })
        }
      }
    }
  }
  return devices
}

/** Only devices that have a value to print count. */
function devicesWithValue(panels: Panel[], kind: ProtectionLabelKind): Device[] {
  const key = PROTECTION_LABEL_KEYS[kind][0]
  return protectionDevices(panels).filter(({ device }) =>
    getRawProtectionLabelParts(device).some((part) => part.key === key)
  )
}

function appliesTo(device: Device['device'], key: ProtectionLabelKey): boolean {
  const type = 'trunkPosition' in device ? device.protectionType : (device as ProtectionDevice).type
  return protectionLabelKeyAppliesToType(type, key)
}

/** The visibility of each applicable label on each device with a value. */
export function getProtectionLabelValues(panels: Panel[], kind: ProtectionLabelKind): Set<boolean> {
  return new Set(
    devicesWithValue(panels, kind).flatMap(({ device }) =>
      PROTECTION_LABEL_KEYS[kind]
        .filter((key) => appliesTo(device, key))
        .map((key) => isProtectionLabelPartVisible(device, key))
    )
  )
}

export function setProtectionLabelVisibility(
  panels: Panel[],
  kind: ProtectionLabelKind,
  visible: boolean
): Device['ref'][] {
  const changed: Device['ref'][] = []
  for (const { device, ref } of devicesWithValue(panels, kind)) {
    const keys = PROTECTION_LABEL_KEYS[kind].filter(
      (key) => appliesTo(device, key) && isProtectionLabelPartVisible(device, key) !== visible
    )
    if (keys.length === 0) continue
    device.symbolLabelDisplay = {
      ...device.symbolLabelDisplay,
      visibility: {
        ...device.symbolLabelDisplay?.visibility,
        ...Object.fromEntries(keys.map((key) => [key, visible])),
      },
    }
    changed.push(ref)
  }
  return changed
}
