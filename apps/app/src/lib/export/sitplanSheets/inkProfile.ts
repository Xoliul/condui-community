import type { Box, PlanInkGrid } from './sheetTypes'

/** Values at or below this are scanner noise: they never count as content and never cost a cut. */
export const INK_NOISE = 0.05

export interface InkProfile {
  cellSize: number
  /** Ink a straight line at `pos` (perpendicular to `axis`) passes through between `lo` and `hi`, in plan units. */
  lineCost(axis: 'x' | 'y', pos: number, lo: number, hi: number): number
  /** Bounding box of the inked cells inside `box`, clipped to it; null when there is none. */
  contentBounds(box: Box): Box | null
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/**
 * Prefix sums per column and per row turn "ink along a line" into an O(1) lookup,
 * so scoring thousands of candidate cuts stays cheap on a large raster.
 */
export function createInkProfile(grid: PlanInkGrid): InkProfile | null {
  const { cols, rows, cellSize: cs, originX, originY, values } = grid
  if (!(cols > 0) || !(rows > 0) || !(cs > 0)) return null
  const colPrefix = new Float32Array(cols * (rows + 1))
  const rowPrefix = new Float32Array(rows * (cols + 1))
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const raw = values[r * cols + c] ?? 0
      const v = raw > INK_NOISE ? Math.min(raw, 1) : 0
      colPrefix[c * (rows + 1) + r + 1] = colPrefix[c * (rows + 1) + r]! + v
      rowPrefix[r * (cols + 1) + c + 1] = rowPrefix[r * (cols + 1) + c]! + v
    }
  }
  return {
    cellSize: cs,
    lineCost(axis, pos, lo, hi) {
      if (axis === 'x') {
        const c = Math.floor((pos - originX) / cs)
        if (c < 0 || c >= cols) return 0
        const a = clamp(Math.floor((lo - originY) / cs), 0, rows)
        const b = clamp(Math.ceil((hi - originY) / cs), 0, rows)
        return b <= a ? 0 : (colPrefix[c * (rows + 1) + b]! - colPrefix[c * (rows + 1) + a]!) * cs
      }
      const r = Math.floor((pos - originY) / cs)
      if (r < 0 || r >= rows) return 0
      const a = clamp(Math.floor((lo - originX) / cs), 0, cols)
      const b = clamp(Math.ceil((hi - originX) / cs), 0, cols)
      return b <= a ? 0 : (rowPrefix[r * (cols + 1) + b]! - rowPrefix[r * (cols + 1) + a]!) * cs
    },
    contentBounds(box) {
      const c0 = clamp(Math.floor((box.x0 - originX) / cs), 0, cols)
      const c1 = clamp(Math.ceil((box.x1 - originX) / cs), 0, cols)
      const r0 = clamp(Math.floor((box.y0 - originY) / cs), 0, rows)
      const r1 = clamp(Math.ceil((box.y1 - originY) / cs), 0, rows)
      let minC = Infinity
      let maxC = -1
      let minR = Infinity
      let maxR = -1
      for (let r = r0; r < r1; r++) {
        for (let c = c0; c < c1; c++) {
          if ((values[r * cols + c] ?? 0) > INK_NOISE) {
            if (c < minC) minC = c
            if (c > maxC) maxC = c
            if (r < minR) minR = r
            if (r > maxR) maxR = r
          }
        }
      }
      if (maxC < 0) return null
      return {
        x0: Math.max(box.x0, originX + minC * cs),
        x1: Math.min(box.x1, originX + (maxC + 1) * cs),
        y0: Math.max(box.y0, originY + minR * cs),
        y1: Math.min(box.y1, originY + (maxR + 1) * cs),
      }
    },
  }
}
