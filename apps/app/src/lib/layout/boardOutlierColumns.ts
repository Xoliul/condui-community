/**
 * Packs a board tighter: a circuit that towers over the rest of its board is drawn in columns even when it is
 * under the absolute 16-row cap (`circuitColumns.ts`), so one long stack no longer sets the height of the whole
 * board. Heights are counted in standard rows of drawn height (a row with tall text counts for more than one).
 *
 * Rule, per board: take the circuits tallest first; for each one that can split, R is the tallest column of the
 * other circuits, never below `BOARD_OUTLIER_FLOOR_ROWS`. It splits when it is taller than R times
 * `BOARD_OUTLIER_FACTOR`, into the fewest columns that are each at most R tall (floor included) and hold at least
 * `BOARD_OUTLIER_MIN_ROWS_PER_COLUMN` rows, and only if the board's tallest column drops by at least
 * `BOARD_OUTLIER_MIN_GAIN`. The pass is deterministic (tallest first, ties by id) and a split circuit counts with its new
 * height for the next ones. A board whose circuits are all about as tall changes nothing.
 */
import { splitRowsByWeight } from './splitRowsByWeight'

export const BOARD_OUTLIER_FACTOR = 1.2
export const BOARD_OUTLIER_FLOOR_ROWS = 6
export const BOARD_OUTLIER_MIN_ROWS_PER_COLUMN = 3
export const BOARD_OUTLIER_MIN_GAIN = 0.15
const EPSILON = 1e-6

export interface BoardCircuitHeight {
  id: string
  /** Drawn height of each row in standard rows. */
  weights: readonly number[]
  /** Columns the absolute rule already gives this circuit, or null for one stack. */
  starts: readonly number[] | null
  /** Whether the circuit may be drawn in automatic columns at all. */
  eligible: boolean
}

function tallestColumn(weights: readonly number[], starts: readonly number[] | null): number {
  const cuts = starts ?? [0]
  return Math.max(0, ...cuts.map((start, column) =>
    weights.slice(start, cuts[column + 1] ?? weights.length).reduce((sum, weight) => sum + weight, 0)))
}

/** Start rows of the outlier circuits of a board, by circuit id (circuits that stay as they are are absent). */
export function planBoardOutlierColumns(circuits: readonly BoardCircuitHeight[]): Map<string, number[]> {
  const heights = new Map(circuits.map((circuit) => [circuit.id, tallestColumn(circuit.weights, circuit.starts)]))
  const result = new Map<string, number[]>()
  const candidates = circuits
    .filter((circuit) => circuit.eligible && !circuit.starts && circuit.weights.length >= 2 * BOARD_OUTLIER_MIN_ROWS_PER_COLUMN)
    .sort((a, b) => heights.get(b.id)! - heights.get(a.id)! || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  for (const candidate of candidates) {
    const height = heights.get(candidate.id)!
    const others = Math.max(0, ...circuits.filter((circuit) => circuit.id !== candidate.id).map((circuit) => heights.get(circuit.id)!))
    const limit = Math.max(others, BOARD_OUTLIER_FLOOR_ROWS)
    if (height <= limit * BOARD_OUTLIER_FACTOR + EPSILON) continue
    const boardBefore = Math.max(height, others)
    const maxColumns = Math.floor(candidate.weights.length / BOARD_OUTLIER_MIN_ROWS_PER_COLUMN)
    for (let columns = Math.max(2, Math.ceil(height / limit - EPSILON)); columns <= maxColumns; columns++) {
      const starts = splitRowsByWeight(candidate.weights, columns)
      const fits = starts.length > 1 && starts.every((start, column) =>
        (starts[column + 1] ?? candidate.weights.length) - start >= BOARD_OUTLIER_MIN_ROWS_PER_COLUMN)
      const newHeight = tallestColumn(candidate.weights, starts)
      if (!fits || newHeight > limit + EPSILON) continue
      if (Math.max(others, newHeight) <= boardBefore * (1 - BOARD_OUTLIER_MIN_GAIN) + EPSILON) {
        result.set(candidate.id, starts)
        heights.set(candidate.id, newHeight)
      }
      break
    }
  }
  return result
}
