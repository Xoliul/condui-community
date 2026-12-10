/**
 * Which layout row a trunk device sits under or over. `trunkPosition` counts the root rows of the device's own
 * stem (see `eendraad/trunkDeviceStems.ts`); the layout row list of a circuit with risers holds every stem, so the
 * lookups below narrow it to the device's stem first. Circuits without root stems keep the old direct indexing.
 */
import type { Circuit, TrunkDevice } from '@/types/schema'
import { circuitHasRootStems } from '@/lib/wires/riserStems'
import { getTrunkDevicePosition, getTrunkDeviceStem } from '@/lib/eendraad/trunkDeviceStems'
import type { BranchLayout } from './wireSegments'

/** Root rows of one stem, in drawing order; a row without run data is on the trunk's own stack. */
export function getStemLayoutRoots<T extends Pick<BranchLayout, 'forkFrom' | 'parallelTo' | 'column'>>(rows: readonly T[], stem: number): T[] {
  return rows.filter((row) => !row.forkFrom && !row.parallelTo && (row.column?.stem ?? 0) === stem)
}

/** The row the device sits directly above (`p - 1` of its stem); `undefined` on the shared part. */
export function getLayoutRowAboveDevice<T extends Pick<BranchLayout, 'forkFrom' | 'parallelTo' | 'column'>>(
  circuit: Pick<Circuit, 'branches'>, rows: readonly T[], device: Pick<TrunkDevice, 'trunkPosition'>,
): T | undefined {
  const position = getTrunkDevicePosition(device)
  if (!circuitHasRootStems(circuit)) return rows[position - 1]
  return getStemLayoutRoots(rows, getTrunkDeviceStem(device))[position - 1]
}
