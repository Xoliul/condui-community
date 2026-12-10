/**
 * How tall a circuit's rows really draw, for the automatic column split. A plain row takes one row spacing;
 * a row whose text (a KNX address block, a description, a wrapped note) pushes the next row up takes more.
 * The numbers come from `getStackBranchYs`, the same function that places the rows, so the split matches the drawing
 * and stays deterministic: no text is measured in the browser.
 */
import type { Circuit, ProtectionDevice } from '@/types/schema'
import { DOMOTICA_OUTPUT_SPACING } from '@/lib/domoticaLayout'
import { LAYOUT_CONSTANTS } from './bottomUpLayoutConstants'
import { getStackBranchYs } from './circuitStackRowYs'
import { getDomoticaExtraRows } from './domoticaExtraRows'
import { getStandardCircuitBranches } from './endpointChains'

const STACK_ROW_CONSTANTS = {
  SYMBOL_SIZE: LAYOUT_CONSTANTS.SYMBOL_SIZE,
  BRANCH_START_OFFSET: LAYOUT_CONSTANTS.BRANCH_START_OFFSET,
  ENDPOINT_BRANCH_SPACING: LAYOUT_CONSTANTS.ENDPOINT_BRANCH_SPACING,
  TRUNK_DEVICE_SPACING: LAYOUT_CONSTANTS.TRUNK_DEVICE_SPACING,
  DOMOTICA_OUTPUT_SPACING,
}

/**
 * Per row, the height its text adds above one standard row, in standard rows (0 for a plain row). The room a
 * domotica module takes for its own outputs is not counted: `getCircuitRowWeights` already weighs that.
 */
const withoutProtection = new WeakMap<Circuit, number[]>()

export function getCircuitRowTextRows(circuit: Circuit, protection?: ProtectionDevice | null): number[] {
  if (protection) return measureRowTextRows(circuit, protection)
  let rows = withoutProtection.get(circuit)
  if (!rows) withoutProtection.set(circuit, (rows = measureRowTextRows(circuit)))
  return rows
}

function measureRowTextRows(circuit: Circuit, protection?: ProtectionDevice | null): number[] {
  const rows = getStandardCircuitBranches(circuit)
  const spacing = STACK_ROW_CONSTANTS.ENDPOINT_BRANCH_SPACING
  const ys = getStackBranchYs(circuit, rows, 0, 0, STACK_ROW_CONSTANTS, protection)
  return ys.map((y, index) => {
    const previous = rows[index - 1]
    const drawnPitch = index === 0 ? spacing - y : ys[index - 1]! - y
    const moduleGrowth = previous ? getDomoticaExtraRows(previous) * DOMOTICA_OUTPUT_SPACING : 0
    return Math.max(0, drawnPitch - spacing - moduleGrowth) / spacing
  })
}
