import { isStripLedSupplyTapCircuit } from '@/lib/supplyTaps/stripTapLoads'
import type { Circuit, TrunkDevice } from '@/types/schema'
import { getVisibleConversionLabelParts } from '@/lib/conversionLabels'
import { getVisibleCertificationLabelParts } from '@/lib/certificationLabels'
import { countSymbolLabelVisualLines } from '@/lib/symbolLabelMetrics'
import { isSymbolLabelVisible } from '@/lib/symbolLabels'
import { getScopedConductorColourRise } from './conductorColourSpacing'

export const TERMINAL_STRIP_WIRE_LABEL_SPAN = 56
/** Keep the circuit's cable caption on the lower trunk beside its protection. */
export const CIRCUIT_WIRE_LABEL_BASE_SPAN = 80
/** Lead from a supply tap's T to its terminal strip: inside the cabinet, so no cable caption. */
export const STRIP_TAP_LEAD_GAP = 34

/** Distance from a protection (or a tap's T) to its first trunk device. */
export function getTrunkDeviceMcbGap(circuit: Circuit, defaultGap: number): number {
  if (isStripLedSupplyTapCircuit(circuit)) return STRIP_TAP_LEAD_GAP
  // The core-colour row of the first section needs its height beside the stem (0 when none).
  const rise = getScopedConductorColourRise(circuit.id)
  return rise > 0 ? Math.max(defaultGap, rise + TRUNK_DEVICE_SYMBOL_ALLOWANCE) : defaultGap
}
export const TRUNK_DEVICE_BRANCH_CLEARANCE = 10
/** Centre-to-centre distance minus the visible wire: half the breaker and half the device symbol. */
const TRUNK_DEVICE_SYMBOL_ALLOWANCE = 30

/** Generic vertical trunk specs are centered beside the symbol at 10 units per line. */
export function getTrunkDeviceVerticalPaintHeight(device: TrunkDevice, symbolSize: number): number {
  if (device.type !== 'conversion') return symbolSize
  const labels = [
    ...getVisibleConversionLabelParts(device).map((part) => part.text),
    ...getVisibleCertificationLabelParts(device).map((part) => part.text),
    ...(isSymbolLabelVisible(device.symbolLabelDisplay, 'trunkDeviceNotes', true)
      ? [(device.notes ?? '').trim()]
      : []),
  ]
  return Math.max(symbolSize, labels.reduce((height, text) => height + countSymbolLabelVisualLines(text) * 10, 0))
}
