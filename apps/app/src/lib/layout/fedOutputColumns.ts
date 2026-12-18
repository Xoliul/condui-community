import type { Endpoint } from '@/types/schema'

/**
 * Columns the subtree fed from each output of a horizontal domotica module takes, as measured by the
 * layout pass (`fedSubtreeLayout.ts`) before it measures anything else. `getHorizontalDomoticaColumns`
 * adds them to the columns of the output's own line, the way a nested horizontal module widens its
 * parent output. Keyed on the module object like the output caption registry: the layout pass sets
 * (or clears) it for every module of a panel on each run, so a stale entry is overwritten, not kept.
 */
const columnsByModule = new WeakMap<Endpoint, readonly number[]>()
let anySet = false

export function setFedOutputColumns(module: Endpoint, columns: readonly number[] | undefined): void {
  if (columns && columns.some((value) => value > 0)) {
    anySet = true
    columnsByModule.set(module, columns)
  } else columnsByModule.delete(module)
}

export function getFedOutputColumns(module: Endpoint): readonly number[] | undefined {
  return columnsByModule.get(module)
}

/** Forgets the columns of every module in `circuits` (cheap when nothing was ever registered). */
export function resetFedOutputColumns(circuits: readonly { endpoints: readonly Endpoint[] }[]): void {
  if (!anySet) return
  for (const circuit of circuits) {
    for (const endpoint of circuit.endpoints) if (endpoint.symbol === 'domotica') columnsByModule.delete(endpoint)
  }
}
