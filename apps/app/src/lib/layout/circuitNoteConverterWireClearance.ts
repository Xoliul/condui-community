import type { Circuit } from '@/types/schema'
import {
  getCircuitConverterDcConnectionCount,
  supportsCircuitConverterDcConnections,
} from './circuitConverterGeometry'

export const CIRCUIT_NOTE_CONVERTER_LIFT = 44

/** Lift a vertical circuit note above the branch labels on a multi-output converter circuit. */
export function getCircuitNoteConverterWireClearanceLift(
  circuit: Circuit | undefined,
  orientation: 'horizontal' | 'vertical'
): number {
  if (
    orientation !== 'vertical' ||
    !(circuit?.trunkDevices ?? []).some(
      (device) =>
        !device.converterDcConnection &&
        supportsCircuitConverterDcConnections(device) &&
        getCircuitConverterDcConnectionCount(device) > 1
    )
  ) {
    return 0
  }

  return CIRCUIT_NOTE_CONVERTER_LIFT
}
