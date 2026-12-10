/**
 * Trunk converters on a circuit with manual risers: every stem may carry its own converter (one per stem), and the
 * stem's rows are that converter's DC outputs. Without root stems the circuit keeps its single converter and the
 * circuit-wide lookups (`circuitConverterGeometry.ts`).
 */
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import type { Branch, Circuit, TrunkDevice } from '@/types/schema'
import { circuitHasRootStems } from '@/lib/wires/riserStems'
import { isRiserConverterDevice } from './oneWireRiserDevices'
import { getTrunkDeviceStem } from './trunkDeviceStems'

type Rows = Pick<Circuit, 'branches' | 'trunkDevices'>

/** The trunk converters of a circuit with root stems, one per stem at most is supported. */
export function getStemConverters(circuit: Rows): TrunkDevice[] {
  return circuitHasRootStems(circuit) ? (circuit.trunkDevices ?? []).filter(isRiserConverterDevice) : []
}

/** The stem a converter sits on (its DC outputs are the rows of that stem). */
export function getConverterStem(device: Pick<TrunkDevice, 'riserStem'>): number {
  return getTrunkDeviceStem({ riserStem: device.riserStem, trunkPosition: 0 })
}

/** The converter of one stem, if any. */
export function getStemConverter(circuit: Rows, stem: number): TrunkDevice | undefined {
  return getStemConverters(circuit).find((device) => getConverterStem(device) === stem)
}

const dcCount = (device: TrunkDevice): number => Math.max(1, Math.min(4, Math.trunc(device.conversionProps?.dcConnectionCount ?? 1)))

/** Root rows of a stem whose converter has several DC outputs: they are drawn as the converter's outputs, not as rows. */
export function getConverterOutputRootIds(circuit: Rows): Set<string> {
  const result = new Set<string>()
  for (const device of getStemConverters(circuit)) {
    if (dcCount(device) < 2) continue
    for (const branch of circuit.branches ?? []) if (isOneWireRootRow(branch) && !branch.dcBusId && (branch.stem ?? 0) === getConverterStem(device)) result.add(branch.id)
  }
  return result
}

/** The first root row of the converter's stem that is not an explicit output: output 0 of a widened converter. */
export function getStemConverterPrimaryBranch(circuit: Pick<Circuit, 'branches' | 'endpoints'>, device: TrunkDevice): Branch | undefined {
  const stem = getConverterStem(device)
  const converterChildren = new Set(circuit.endpoints.filter((endpoint) => !!endpoint.converterDcConnection).map((endpoint) => endpoint.id))
  return (circuit.branches ?? []).find((branch) => isOneWireRootRow(branch) && !branch.dcBusId && (branch.stem ?? 0) === stem &&
    branch.endpointIds.length > 0 && !branch.endpointIds.some((id) => converterChildren.has(id)))
}
