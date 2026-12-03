/**
 * Long final circuits are drawn as side-by-side columns: the trunk rises to a horizontal crossbar
 * above the cable caption and parallel risers carry consecutive rows. This is drawing only; the
 * rows, their numbering and the cable stay those of the single stack.
 *
 * Eligibility, the row split and the shared helpers live here; X comes from the envelope
 * (`columnAnchorOffsets`), Y from the branch pass post-step in `circuitColumnRows.ts`.
 */
import { isEnergyConversionEndpointSymbol } from '@/lib/eendraad/endpointInsertAfter'
import { getBranchConverterMetadataCalloutHeight } from './circuitConverterMetadataCallouts'
import { isCircuitConverterDcChild, supportsCircuitConverterDcConnections } from './circuitConverterGeometry'
import { isRiserConverterDevice } from '@/lib/eendraad/oneWireRiserDevices'
import { getBranchStem, circuitHasRootStems } from '@/lib/wires/riserStems'
import type { Circuit, Endpoint, ProtectionDevice, TrunkDevice } from '@/types/schema'
import type { BranchLayout } from './wireSegments'
import { getStandardCircuitBranches } from './endpointChains'
import { isHorizontalDomotica } from './domoticaHorizontalGeometry'
import { getDomoticaExtraRows } from './domoticaExtraRows'

import { CIRCUIT_COLUMN_MAX_ROWS } from '@/lib/eendraad/columnRowLimit'
export { CIRCUIT_COLUMN_MAX_ROWS }

let overrideForTests: boolean | null = null

/** Test-only switch to compare with the single stack; `null` restores the default (on). */
export function setOneWireColumnsOverrideForTests(value: boolean | null): void {
  overrideForTests = value
}

export function oneWireColumnsEnabled(): boolean {
  return overrideForTests ?? true
}

export { getBranchStem, circuitHasRootStems }

export interface CircuitColumnPlanOptions {
  protection?: ProtectionDevice | null
  circuitMap?: ReadonlyMap<string, Circuit>
}

/** `stemConverters`: a circuit with risers may carry a trunk converter per stem, with solar panels on its DC outputs. */
function isExcludedEndpoint(endpoint: Endpoint, stemConverters = false): boolean {
  const symbol = endpoint.symbol ?? ''
  // A transformer on a module output is an ordinary link of that output's chain.
  const outputTransformer = symbol === 'transformer' && !!endpoint.domoticaChildProps
  return (
    // A horizontal module is the last row of its trunk, so only a circuit with risers draws it in runs.
    symbol === 'panel_distribution' || false || (symbol === 'solar_panel' && !stemConverters) ||
    symbol === 'battery' || (isEnergyConversionEndpointSymbol(symbol) && !outputTransformer) ||
    (isCircuitConverterDcChild(endpoint) && !stemConverters) || getBranchConverterMetadataCalloutHeight(endpoint) > 0
  )
}

/** A device between rows only stays on the stack of a circuit with manual risers (`allowBetweenRows`): see `oneWireRiserDevices`. */
function isExcludedTrunkDevice(device: TrunkDevice, allowBetweenRows: boolean): boolean {
  if (allowBetweenRows && isRiserConverterDevice(device)) return false
  return (
    (device.trunkPosition !== 0 && !allowBetweenRows) || device.type === 'dc_bus' || !!device.supplyPath ||
    !!device.converterDcConnection || supportsCircuitConverterDcConnections(device) ||
    isEnergyConversionEndpointSymbol(device.symbol)
  )
}

function isNestedInSupplyTap(circuit: Circuit, circuitMap: ReadonlyMap<string, Circuit>): boolean {
  const seen = new Set<string>([circuit.id])
  let current = circuit
  for (;;) {
    const parent = [...circuitMap.values()].find((candidate) => candidate.subCircuitIds?.includes(current.id))
    if (!parent || seen.has(parent.id)) return false
    if (parent.supplyTap) return true
    seen.add(parent.id)
    current = parent
  }
}

/** Structural eligibility for runs (automatic columns and manual risers); forks are fine, legs move with their root. */
export function isCircuitColumnEligible(circuit: Circuit, options: CircuitColumnPlanOptions = {}): boolean {
  if (
    circuit.code === 'PANEL' ||
    circuit.dcBusSource || circuit.supplySource || circuit.supplyTap || options.protection?.supplyTap ||
    circuit.branches?.some((branch) => !!branch.dcBusId) ||
    circuit.endpoints.some((endpoint) => isExcludedEndpoint(endpoint, circuitHasRootStems(circuit))) || (circuit.trunkDevices ?? []).some((device) => isExcludedTrunkDevice(device, circuitHasRootStems(circuit)))
  ) {
    return false
  }
  return !(options.circuitMap && isNestedInSupplyTap(circuit, options.circuitMap))
}

/**
 * Start index of `columns` balanced consecutive runs over rows of the given weights. A row is never split,
 * and no cut is made before row `minCut`.
 */
export function splitRowsByWeight(weights: readonly number[], columns: number, minCut = 1): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  const base = Math.floor(total / columns)
  const extra = total % columns
  const boundaries = [0]
  for (const weight of weights) boundaries.push(boundaries.at(-1)! + weight)
  const starts = [0]
  for (let column = 1; column < columns; column++) {
    const ideal = column * base + Math.min(column, extra)
    let best = Math.max(starts.at(-1)! + 1, minCut)
    for (let index = best; index < weights.length; index++) {
      if (Math.abs(boundaries[index]! - ideal) < Math.abs(boundaries[best]! - ideal)) best = index
    }
    if (best < weights.length && best > starts.at(-1)!) starts.push(best)
  }
  return starts
}

/**
 * How many rows each branch counts for. A domotica module counts one row per output, so two 8-output
 * modules are as long as 16 plain rows.
 */
export function getCircuitRowWeights(circuit: Circuit): number[] {
  return getStandardCircuitBranches(circuit).map((endpoints) => {
    // Legs after a junction are left out, so drawing one never moves a module to another column.
    return 1 + getDomoticaExtraRows(endpoints.filter((endpoint) => !endpoint.domoticaChildProps?.fork), true)
  })
}

/** Start row of every column (balanced consecutive runs), or null when the circuit stays one stack. */
export function planCircuitColumns(
  circuit: Circuit,
  rowCount: number,
  options: CircuitColumnPlanOptions = {}
): number[] | null {
  if (!oneWireColumnsEnabled()) return null
  const hasModule = circuit.endpoints.some((endpoint) => endpoint.symbol === 'domotica')
  if (!hasModule && rowCount <= CIRCUIT_COLUMN_MAX_ROWS) return null
  // Circuits with stems are planned by `planCircuitRuns`; one that cannot draw them stays one stack.
  if (circuitHasRootStems(circuit) || !isCircuitColumnEligible(circuit, options)) return null
  if (hasModule) return planModuleColumns(circuit, rowCount)
  const columns = Math.ceil(rowCount / CIRCUIT_COLUMN_MAX_ROWS)
  const base = Math.floor(rowCount / columns)
  const extra = rowCount % columns
  const starts: number[] = []
  let row = 0
  for (let column = 0; column < columns; column++) {
    starts.push(row)
    row += base + (column < extra ? 1 : 0)
  }
  return starts
}

/** Modules fold from the limit on (two 8-output modules), and each module stays whole in one column. */
function planModuleColumns(circuit: Circuit, rowCount: number): number[] | null {
  // Horizontal modules are wide: from the second on, each one gets a column of its own, side by side.
  const rows = getStandardCircuitBranches(circuit)
  const horizontal = rows.map((endpoints) => endpoints.some((endpoint) => isHorizontalDomotica(endpoint)))
  if (rows.length === rowCount && horizontal.filter(Boolean).length >= 2) {
    const starts = [0]
    horizontal.forEach((isHorizontal, index) => {
      if (index > 0 && (isHorizontal || horizontal[index - 1]) && starts.at(-1) !== index) starts.push(index)
    })
    return starts.length > 1 ? starts : null
  }
  const weights = getCircuitRowWeights(circuit)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (weights.length !== rowCount || total < CIRCUIT_COLUMN_MAX_ROWS) return null
  const starts = splitRowsByWeight(weights, Math.max(2, Math.ceil(total / CIRCUIT_COLUMN_MAX_ROWS)))
  return starts.length > 1 ? starts : null
}

/** Rows of the circuit's own trunk: everything except the extra columns. */
export function getTrunkOwnBranches<T extends Pick<BranchLayout, 'column'>>(branches: T[]): T[] {
  return branches.some((branch) => branch.column) ? branches.filter((branch) => !branch.column || branch.column.index === 0) : branches
}

/** Moves the crossbar of a branch row along with a vertical shift of the branch. */
export function shiftBranchColumn(branch: Pick<BranchLayout, 'column'>, dy: number): void {
  if (branch.column) branch.column.crossbarY += dy
}

/** Copy of a branch column carrying a new crossbar position (branch copies must not share it). */
export function offsetBranchColumn(column: BranchLayout['column'], dy: number): BranchLayout['column'] {
  return column && { ...column, crossbarY: column.crossbarY + dy }
}

export interface ColumnRowExtent { left: number; right: number }

/** Riser offsets from the anchor (column 0 = 0) and the painted union, from per-row extents around each riser. */
export function measureCircuitColumnOffsets(
  starts: number[],
  rowExtents: ColumnRowExtent[],
  gutter: number
): { offsets: number[]; left: number; right: number } {
  const offsets: number[] = []
  let left = 0
  let right = 0
  let previousRight = 0
  starts.forEach((start, column) => {
    const end = starts[column + 1] ?? rowExtents.length
    const rows = rowExtents.slice(start, end)
    const columnLeft = Math.min(0, ...rows.map((row) => row.left))
    const columnRight = Math.max(0, ...rows.map((row) => row.right))
    const offset = column === 0 ? 0 : previousRight + gutter - columnLeft
    offsets.push(offset)
    left = Math.min(left, offset + columnLeft)
    right = Math.max(right, offset + columnRight)
    previousRight = offset + columnRight
  })
  return { offsets, left, right }
}

/** One riser of a circuit: `count` consecutive rows from `startRow`, `offsetX` right of the trunk. */
export interface CircuitColumnRun {
  startRow: number
  count: number
  offsetX: number
}

/** The automatic runs (starts from the 16-row rule, risers from the envelope), or null for one stack. */
export function planCircuitColumnRuns(
  circuit: Circuit,
  rowCount: number,
  columnAnchorOffsets: readonly number[] | undefined,
  options: CircuitColumnPlanOptions = {}
): CircuitColumnRun[] | null {
  const starts = columnAnchorOffsets ? planCircuitColumns(circuit, rowCount, options) : null
  if (!starts || !columnAnchorOffsets || starts.length !== columnAnchorOffsets.length) return null
  return starts.map((startRow, index) => ({
    startRow,
    count: (starts[index + 1] ?? rowCount) - startRow,
    offsetX: columnAnchorOffsets[index]!,
  }))
}
