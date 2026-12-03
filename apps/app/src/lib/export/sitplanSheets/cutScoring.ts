import { a0, a1, EPS, p0, p1, pagesOf, type Axis, type Ctx } from './sheetContext'
import type { Box, PlanSheetCut } from './sheetTypes'

const MAX_SAMPLES = 8000

export interface Candidate extends PlanSheetCut {
  primary: number
  pages: number
}

/** First index whose value is greater than `v`. */
function upperBound(arr: Float64Array, v: number): number {
  let lo = 0
  let hi = arr.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (arr[mid]! <= v) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** Adds +1 over every sampled position strictly inside (lo, hi). */
function markInterval(diff: Int32Array, pos: Float64Array, lo: number, hi: number, eps: number) {
  const first = upperBound(pos, lo + eps)
  const last = upperBound(pos, hi - eps - EPS) - 1
  if (first <= last) {
    diff[first]!++
    diff[last + 1]!--
  }
}

/**
 * Scores every position along one axis with 1D sweeps (difference arrays + prefix sums over the
 * ink and building mask): O(items log samples + samples), independent of items * samples.
 * Every position is allowed; each page beyond the minimum costs weights.page and each metre of
 * cut line inside a building costs weights.building, so a gap beats slicing a wing.
 * \`force\` also scores an axis that already fits one page (used to separate buildings).
 */
export function evaluateAxis(ctx: Ctx, reg: Box, axis: Axis, limit: number, syms: Box[], wires: Box[], force = false): Candidate | null {
  const origin = a0(reg, axis)
  const len = a1(reg, axis) - origin
  const pages = pagesOf(len, limit)
  if (pages <= 1 && !force) return null

  const step = Math.max(Math.min(limit / 50, ctx.ink?.cellSize ?? Infinity, ctx.buildings?.cellSize ?? Infinity), len / MAX_SAMPLES)
  const raw: number[] = []
  for (let k = 1; k * step < len - step * 1e-6; k++) raw.push(k * step)
  raw.push(limit, len - limit)
  raw.sort((x, y) => x - y)
  const allowed: number[] = []
  for (const p of raw) {
    if (p <= len * 1e-9 || p >= len * (1 - 1e-9)) continue
    if (allowed.length && p - allowed[allowed.length - 1]! < len * 1e-9) continue
    allowed.push(p)
  }
  if (!allowed.length) return null
  const pos = Float64Array.from(allowed)
  const eps = len * 1e-9

  const symDiff = new Int32Array(pos.length + 1)
  const wireDiff = new Int32Array(pos.length + 1)
  const pLo = p0(reg, axis)
  const pHi = p1(reg, axis)
  for (const s of syms) {
    if (p1(s, axis) > pLo + EPS && p0(s, axis) < pHi - EPS) {
      markInterval(symDiff, pos, a0(s, axis) - origin, a1(s, axis) - origin, eps)
    }
  }
  for (const w of wires) markInterval(wireDiff, pos, a0(w, axis) - origin, a1(w, axis) - origin, eps)

  const { weights } = ctx
  const sym = new Int32Array(pos.length)
  const wire = new Int32Array(pos.length)
  const inkCost = new Float64Array(pos.length)
  const metres = new Float64Array(pos.length)
  const primary = new Float64Array(pos.length)
  let symRun = 0
  let wireRun = 0
  let min = Infinity
  for (let i = 0; i < pos.length; i++) {
    symRun += symDiff[i]!
    wireRun += wireDiff[i]!
    sym[i] = symRun
    wire[i] = wireRun
    inkCost[i] = ctx.ink ? ctx.ink.lineCost(axis, origin + pos[i]!, pLo, pHi) : 0
    metres[i] = ctx.buildings ? ctx.buildings.lineCost(axis, origin + pos[i]!, pLo, pHi) / ctx.unitsPerMeter : 0
    const extra = pagesOf(pos[i]!, limit) + pagesOf(len - pos[i]!, limit) - pages
    primary[i] =
      weights.symbol * symRun + weights.wire * wireRun + weights.ink * inkCost[i]! + weights.page * extra + weights.building * metres[i]!
    if (primary[i]! < min) min = primary[i]!
  }

  // Runs of equally cheap, adjacent positions are white space: cut in the middle of the one
  // closest to the centre (the balance term only breaks ties between equally empty runs).
  const tol = EPS * (1 + Math.abs(min))
  let best: { first: number; last: number; dist: number } | null = null
  for (let i = 0; i < pos.length; ) {
    if (primary[i]! > min + tol) {
      i++
      continue
    }
    let j = i
    while (j + 1 < pos.length && primary[j + 1]! <= min + tol && pos[j + 1]! - pos[j]! <= step * 1.0001) j++
    const dist = weights.balance > 0 ? Math.abs((pos[i]! + pos[j]!) / 2 - len / 2) : i
    if (!best || dist < best.dist - EPS) best = { first: i, last: j, dist }
    i = j + 1
  }
  if (!best) return null
  return {
    axis,
    position: origin + (pos[best.first]! + pos[best.last]!) / 2,
    symbolsCut: sym[best.first]!,
    wiresCrossed: wire[best.first]!,
    inkCost: inkCost[best.first]!,
    buildingMetres: metres[best.first]!,
    primary: min,
    pages,
  }
}
