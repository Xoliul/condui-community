/**
 * Start index of `columns` balanced consecutive runs over rows of the given weights. A row is never split,
 * and no cut is made before row `minCut`.
 */
export function splitRowsByWeight(weights: readonly number[], columns: number, minCut = 1): number[] {
  const total = weights.reduce((sum, weight) => sum + weight, 0)
  // Whole-row weights keep the historic rounding; fractional ones (rows that draw taller) divide exactly.
  const whole = Number.isInteger(total)
  const base = whole ? Math.floor(total / columns) : total / columns
  const extra = whole ? total % columns : 0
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
