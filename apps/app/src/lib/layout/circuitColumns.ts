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
import { getCircuitRowTextRows } from './circuitColumnHeights'
import { splitRowsByWeight } from './splitRowsByWeight'
import { planBoardOutlierColumns } from './boardOutlierColumns'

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

export { splitRowsByWeight }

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

/** Float tolerance when comparing drawn heights counted in standard rows. */
const COLUMN_HEIGHT_EPSILON = 1e-6

/** The absolute rule: more than 16 standard rows of drawn height. */
function planAbsoluteColumns(
  circuit: Circuit,
  rowCount: number,
  options: CircuitColumnPlanOptions = {}
): number[] | null {
  if (!oneWireColumnsEnabled()) return null
  const hasModule = circuit.endpoints.some((endpoint) => endpoint.symbol === 'domotica')
  // Circuits with stems are planned by `planCircuitRuns`; one that cannot draw them stays one stack.
  if (rowCount < 2 || circuitHasRootStems(circuit) || !isCircuitColumnEligible(circuit, options)) return null
  // Rows with tall text make the circuit longer than its row count says: those split by drawn height.
  const textRows = getCircuitRowTextRows(circuit, options.protection)
  const tall = textRows.length === rowCount && textRows.some((rows) => rows > COLUMN_HEIGHT_EPSILON)
  if (hasModule) return planModuleColumns(circuit, rowCount, tall ? textRows : null)
  if (tall) return planColumnsByHeight(textRows.map((rows) => 1 + rows), false)
  if (rowCount <= CIRCUIT_COLUMN_MAX_ROWS) return null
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

/** Drawn height of each row in standard rows, text included (the plain row weights when the rows do not line up). */
function getDrawnRowWeights(circuit: Circuit): number[] {
  const weights = getCircuitRowWeights(circuit)
  const textRows = getCircuitRowTextRows(circuit)
  return textRows.length === weights.length ? weights.map((weight, index) => weight + textRows[index]!) : weights
}

interface BoardPlanCache { circuits: Circuit[]; plan: Map<string, number[]> }
const boardPlans = new WeakMap<ReadonlyMap<string, Circuit>, BoardPlanCache>()

/** Outlier columns of every circuit of a board (see `boardOutlierColumns.ts`); the same plan for the envelope and the branch pass. */
function getBoardOutlierPlan(circuitMap: ReadonlyMap<string, Circuit>): Map<string, number[]> {
  const circuits = [...circuitMap.values()]
  const cached = boardPlans.get(circuitMap)
  if (cached && cached.circuits.length === circuits.length && cached.circuits.every((circuit, index) => circuit === circuits[index])) return cached.plan
  const plan = oneWireColumnsEnabled()
    ? planBoardOutlierColumns(circuits.map((circuit) => {
        const rows = getStandardCircuitBranches(circuit).length
        const options = { circuitMap }
        const starts = rows >= 2 && !circuitHasRootStems(circuit) ? planAbsoluteColumns(circuit, rows, options) : null
        const eligible = !circuitHasRootStems(circuit) && isCircuitColumnEligible(circuit, options) &&
          !getStandardCircuitBranches(circuit).some((endpoints) => endpoints.some((endpoint) => isHorizontalDomotica(endpoint)))
        return { id: circuit.id, weights: getDrawnRowWeights(circuit), starts, eligible }
      }))
    : new Map<string, number[]>()
  boardPlans.set(circuitMap, { circuits, plan })
  return plan
}

/**
 * Start row of every column (balanced consecutive runs), or null when the circuit stays one stack: the absolute
 * rule first, then, within its board, the rule for a circuit that towers over the others.
 */
export function planCircuitColumns(
  circuit: Circuit,
  rowCount: number,
  options: CircuitColumnPlanOptions = {}
): number[] | null {
  const own = planAbsoluteColumns(circuit, rowCount, options)
  if (own || !options.circuitMap || !oneWireColumnsEnabled() || !isCircuitColumnEligible(circuit, options)) return own
  const starts = getBoardOutlierPlan(options.circuitMap).get(circuit.id)
  return starts && rowCount === getStandardCircuitBranches(circuit).length ? starts : null
}

/**
 * Balanced runs over rows weighed in standard rows of drawn height; no run is taller than the limit unless a single
 * row already is. A module circuit folds from the limit on, a plain one only above it.
 */
function planColumnsByHeight(weights: readonly number[], withModule: boolean): number[] | null {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (total < CIRCUIT_COLUMN_MAX_ROWS + (withModule ? 0 : COLUMN_HEIGHT_EPSILON)) return null
  const heightOf = (starts: readonly number[], column: number) =>
    weights.slice(starts[column], starts[column + 1] ?? weights.length).reduce((sum, weight) => sum + weight, 0)
  let starts = [0]
  for (let columns = Math.max(withModule ? 2 : 1, Math.ceil(total / CIRCUIT_COLUMN_MAX_ROWS - COLUMN_HEIGHT_EPSILON)); columns <= weights.length; columns++) {
    starts = splitRowsByWeight(weights, columns)
    // A lumpy split can leave one run over the limit: add a run until every one fits (or each row stands alone).
    if (starts.every((_, column) => heightOf(starts, column) <= CIRCUIT_COLUMN_MAX_ROWS + COLUMN_HEIGHT_EPSILON)) break
  }
  return starts.length > 1 ? starts : null
}

/** Modules fold from the limit on (two 8-output modules), and each module stays whole in one column. */
function planModuleColumns(circuit: Circuit, rowCount: number, textRows: readonly number[] | null): number[] | null {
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
  if (weights.length !== rowCount) return null
  if (textRows) return planColumnsByHeight(weights.map((weight, index) => weight + textRows[index]!), true)
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  if (total < CIRCUIT_COLUMN_MAX_ROWS) return null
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
