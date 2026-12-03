import type { SheetBox } from './sheetTypes'

type Limit = { w: number; h: number }
const EPS = 1e-9
/** Two sheets only merge when the union is not much emptier than the sheets themselves. */
const MAX_GROWTH = 1.3
/** A sheet with this many symbols or fewer is a stray, inside a building or not. */
const STRAY_SYMBOLS = 3

const fitsLimit = (l: Limit, w: number, h: number) => (w <= l.w + EPS && h <= l.h + EPS) || (w <= l.h + EPS && h <= l.w + EPS)
const area = (b: SheetBox) => (b.x1 - b.x0) * (b.y1 - b.y0)
const isStray = (b: SheetBox) => (b.syms ?? 99) <= STRAY_SYMBOLS

function union(a: SheetBox, b: SheetBox, normal: Limit): SheetBox {
  const u = { x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) }
  return {
    ...u,
    reduced: !fitsLimit(normal, u.x1 - u.x0, u.y1 - u.y0),
    syms: a.syms === undefined || b.syms === undefined ? undefined : a.syms + b.syms,
    touch: a.touch === undefined || b.touch === undefined ? undefined : a.touch + b.touch,
  }
}

/**
 * Greedily merges neighbouring sheets whose union still fits one page, so slivers (a few symbols
 * beside a building, an almost empty strip) do not become pages of their own. The union fits
 * `normal`, or `hard` when either sheet is already reduced; it is reduced when it exceeds `normal`.
 * The pair with the smallest growth in area goes first; ties keep the earlier pair. Then strays
 * (3 symbols or fewer) join the nearest sheet if the union fits `hard`, whatever
 * the growth; the rest stays and is reported as minor. Deterministic.
 */
export function mergeSheets(items: SheetBox[], normal: Limit, hard: Limit): SheetBox[] {
  const list = items.map((b) => ({ ...b }))
  for (;;) {
    let best: { i: number; j: number; growth: number; box: SheetBox } | null = null
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i]!
        const b = list[j]!
        const box = union(a, b, normal)
        if (!fitsLimit(a.reduced || b.reduced ? hard : normal, box.x1 - box.x0, box.y1 - box.y0)) continue
        const sum = area(a) + area(b)
        // Anything that fits one readable page together may share it; larger (reduced) unions must stay compact.
        if (box.reduced && area(box) > MAX_GROWTH * sum + EPS) continue
        const growth = area(box) - sum
        if (!best || growth < best.growth - EPS) best = { i, j, growth, box }
      }
    }
    if (!best) break
    list[best.i] = best.box
    list.splice(best.j, 1)
  }
  for (let again = true; again; ) {
    again = false
    for (let i = 0; i < list.length && !again; i++) {
      const s = list[i]!
      if (!isStray(s)) continue
      let target = -1
      let targetGap = Infinity
      for (let j = 0; j < list.length; j++) {
        if (j === i) continue
        const o = list[j]!
        const box = union(s, o, normal)
        if (!fitsLimit(hard, box.x1 - box.x0, box.y1 - box.y0)) continue
        const gap = Math.hypot(Math.max(0, s.x0 - o.x1, o.x0 - s.x1), Math.max(0, s.y0 - o.y1, o.y0 - s.y1))
        if (gap < targetGap - EPS) {
          target = j
          targetGap = gap
        }
      }
      if (target < 0) continue
      list[target] = union(s, list[target]!, normal)
      list.splice(i, 1)
      again = true
    }
  }
  return list
}
