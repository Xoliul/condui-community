/**
 * Runs of a circuit drawn side by side: a run is a stretch of consecutive ROOT branches (with all their
 * fork legs) on one stem, `offsetX` right of the trunk. Manual risers (`Branch.stem` k > 0) and the
 * automatic 16-row split both produce runs; the automatic split is computed per stem and only cuts
 * between root subtrees, so adding a riser never reflows the rows of the other stems.
 */
import { getBranchParentEndpointId, isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import type { Branch, Circuit } from '@/types/schema'
import {
  isCircuitColumnEligible, CIRCUIT_COLUMN_MAX_ROWS, oneWireColumnsEnabled, getBranchStem, circuitHasRootStems, splitRowsByWeight,
  type CircuitColumnPlanOptions,
} from './circuitColumns'

export { getBranchStem, circuitHasRootStems }
import { hasOneWireForks } from '@/lib/eendraad/oneWireForkProject'
import { getDomoticaExtraRows } from './domoticaExtraRows'
import { hasOnlyRiserModelDevices } from '@/lib/eendraad/oneWireRiserDevices'
import { getTrunkDevicePosition, getTrunkDeviceStem } from '@/lib/eendraad/trunkDeviceStems'

export type CircuitRunKind = 'riser' | 'auto'

export interface CircuitRunSpec {
  /** 'riser' = first run of a stem k > 0 (its own cable), 'auto' = every other run (one cable, drawn folded). */
  kind: CircuitRunKind
  stem: number
  /** Index in drawing order: 0 = the trunk's own run. */
  column: number
  /** Position of the first root in the stably stem-sorted root list. */
  firstRoot: number
  rootCount: number
  /** Drawn rows (roots plus legs) before this run, and in it. */
  startRow: number
  rowCount: number
}

export interface CircuitRunPlan {
  runs: CircuitRunSpec[]
  /** Root branch ids in drawing order (stably sorted by stem). */
  rootIds: string[]
  /** Drawn rows of each root subtree, in `rootIds` order. */
  rootRows: number[]
  stems: number[]
}

/** First root index of a stem an automatic cut may start at: after its last device between rows (1 without any). */
export function getStemMinCut(circuit: Pick<Circuit, 'trunkDevices'>, stem: number): number {
  return Math.max(1, ...(circuit.trunkDevices ?? []).filter((device) => getTrunkDeviceStem(device) === stem).map((device) => getTrunkDevicePosition(device) + 1))
}

/** Root branches with their subtree row counts, stably sorted by stem. */
export function listRootSubtrees(circuit: Pick<Circuit, 'branches' | 'endpoints'>): Array<{ id: string; stem: number; rows: number; module: boolean }> {
  const byEndpoint = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const branches = (circuit.branches ?? []).filter((branch) => !branch.dcBusId)
  const owner = new Map(branches.flatMap((branch) => branch.endpointIds.map((id) => [id, branch.id] as const)))
  const byId = new Map(branches.map((branch) => [branch.id, branch]))
  const rootOf = (branch: Branch): string | null => {
    const seen = new Set<string>()
    let cursor: Branch | undefined = branch
    while (cursor && !isOneWireRootRow(cursor) && !seen.has(cursor.id)) {
      seen.add(cursor.id)
      const parentId = owner.get(getBranchParentEndpointId(cursor)!)
      cursor = parentId ? byId.get(parentId) : undefined
    }
    return cursor && isOneWireRootRow(cursor) ? cursor.id : null
  }
  const rows = new Map<string, number>()
  const modules = new Set<string>()
  for (const branch of branches) {
    const root = rootOf(branch)
    if (!root) continue
    const endpoints = branch.endpointIds.flatMap((id) => byEndpoint.get(id) ?? [])
    // A domotica module counts one row per output, as it is drawn.
    rows.set(root, (rows.get(root) ?? 0) + 1 + getDomoticaExtraRows(endpoints))
    if (endpoints.some((endpoint) => endpoint.symbol === 'domotica')) modules.add(root)
  }
  return branches.filter(isOneWireRootRow)
    .map((branch, index) => ({ id: branch.id, stem: getBranchStem(branch), rows: rows.get(branch.id) ?? 1, module: modules.has(branch.id), index }))
    .sort((a, b) => a.stem - b.stem || a.index - b.index)
    .map(({ id, stem, rows: count, module }) => ({ id, stem, rows: count, module }))
}

/**
 * Start index (into one stem's roots) of every automatic run: balanced by drawn rows, cut only between roots. No cut
 * is made before root `minCut`: trunk devices between rows stay on the first run's own vertical, so a stem never
 * splits at or above a device (`getStemMinCut`).
 */
export function splitStemRoots(rows: readonly number[], minCut = 1, withModule = false): number[] {
  const total = rows.reduce((sum, count) => sum + count, 0)
  // Modules fold from the limit on (two 8-output modules); plain rows only above it.
  if (total < CIRCUIT_COLUMN_MAX_ROWS + (withModule ? 0 : 1)) return [0]
  return splitRowsByWeight(rows, Math.max(withModule ? 2 : 1, Math.ceil(total / CIRCUIT_COLUMN_MAX_ROWS)), minCut)
}

export function isCircuitRunEligible(circuit: Circuit, options: CircuitColumnPlanOptions = {}): boolean {
  if (!oneWireColumnsEnabled()) return false
  if (!isCircuitColumnEligible(circuit, options)) return false
  // Manual risers split above the devices of the shared part; devices between rows stay on the trunk's own stack.
  return !circuitHasRootStems(circuit) || hasOnlyRiserModelDevices(circuit)
}

/** Circuits whose rows come from the fork layout: with legs or empty rows, or with manual risers that can be drawn. */
export function usesForkRowLayout(circuit: Circuit, options: CircuitColumnPlanOptions = {}): boolean {
  return hasOneWireForks(circuit) || (circuitHasRootStems(circuit) && isCircuitRunEligible(circuit, options))
}

/** The runs of an eligible circuit, or null when it stays one stack (no riser and nothing over 16 rows). */
export function planCircuitRuns(circuit: Circuit, options: CircuitColumnPlanOptions = {}): CircuitRunPlan | null {
  if (!isCircuitRunEligible(circuit, options) || !circuit.branches?.length) return null
  const roots = listRootSubtrees(circuit)
  if (!roots.length) return null
  const runs: CircuitRunSpec[] = []
  const stems = [...new Set(roots.map((root) => root.stem))]
  let row = 0
  for (const stem of stems) {
    const first = roots.findIndex((root) => root.stem === stem)
    const group = roots.filter((root) => root.stem === stem)
    const starts = splitStemRoots(group.map((root) => root.rows), getStemMinCut(circuit, stem), group.some((root) => root.module))
    starts.forEach((start, index) => {
      const end = starts[index + 1] ?? group.length
      const rowCount = group.slice(start, end).reduce((sum, root) => sum + root.rows, 0)
      runs.push({ kind: index === 0 && stem > 0 ? 'riser' : 'auto', stem, column: runs.length, firstRoot: first + start,
        rootCount: end - start, startRow: row, rowCount })
      row += rowCount
    })
  }
  if (runs.length < 2 && stems.length < 2 && stems[0] === 0) return null
  return { runs, rootIds: roots.map((root) => root.id), rootRows: roots.map((root) => root.rows), stems }
}
