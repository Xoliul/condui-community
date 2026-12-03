import type { Ctx, Sym, Wire } from './sheetContext'
import type { Box } from './sheetTypes'

/** Bounding box of a wire after clipping to `reg` (Liang-Barsky), or null when outside. */
export function clipWire(w: Wire, reg: Box): Box | null {
  let t0 = 0
  let t1 = 1
  const dx = w.bx - w.ax
  const dy = w.by - w.ay
  const test = (p: number, q: number) => {
    if (p === 0) return q >= 0
    const t = q / p
    if (p < 0) {
      if (t > t1) return false
      if (t > t0) t0 = t
    } else {
      if (t < t0) return false
      if (t < t1) t1 = t
    }
    return true
  }
  const inside = test(-dx, w.ax - reg.x0) && test(dx, reg.x1 - w.ax) && test(-dy, w.ay - reg.y0) && test(dy, reg.y1 - w.ay)
  if (!inside) return null
  const xa = w.ax + t0 * dx
  const xb = w.ax + t1 * dx
  const ya = w.ay + t0 * dy
  const yb = w.ay + t1 * dy
  return { x0: Math.min(xa, xb), x1: Math.max(xa, xb), y0: Math.min(ya, yb), y1: Math.max(ya, yb) }
}

export interface Content {
  box: Box
  /** Symbols whose centre lies in the region. */
  symbols: number
  /** Building components the symbols and wires touch. */
  buildings: number
}

/**
 * What a region has to print: its symbols, its wires and the buildings they touch (clipped to
 * the region), plus `pad`, clamped to the region. Ink alone creates no sheet; the overview page
 * shows it. Null when the region holds no symbol or wire. Without `withBuildings` only the
 * symbols and wires count (the extent a cut may fall inside).
 */
export function contentOf(ctx: Ctx, reg: Box, syms: Sym[], wires: Wire[], pad: number, withBuildings = true): Content | null {
  const parts: Box[] = []
  const comps = new Set<number>()
  let symbols = 0
  for (const s of syms) {
    const c = { x0: Math.max(s.x0, reg.x0), y0: Math.max(s.y0, reg.y0), x1: Math.min(s.x1, reg.x1), y1: Math.min(s.y1, reg.y1) }
    if (!(c.x1 > c.x0 && c.y1 > c.y0)) continue
    parts.push(c)
    if (s.comp >= 0) comps.add(s.comp)
    const cx = (s.x0 + s.x1) / 2
    const cy = (s.y0 + s.y1) / 2
    if (cx >= reg.x0 && cx <= reg.x1 && cy >= reg.y0 && cy <= reg.y1) symbols++
  }
  for (const w of wires) {
    const c = clipWire(w, reg)
    if (!c) continue
    parts.push(c)
    if (w.comp >= 0) comps.add(w.comp)
  }
  if (!parts.length) return null
  for (const id of withBuildings ? comps : []) {
    const b = ctx.buildingBoxes[id]!
    const c = { x0: Math.max(b.x0, reg.x0), y0: Math.max(b.y0, reg.y0), x1: Math.min(b.x1, reg.x1), y1: Math.min(b.y1, reg.y1) }
    if (c.x1 > c.x0 && c.y1 > c.y0) parts.push(c)
  }
  if (!parts.length) return null
  // A loop, not Math.min(...parts): spreading tens of thousands of wires can overflow the stack.
  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  for (const b of parts) {
    if (b.x0 < x0) x0 = b.x0
    if (b.y0 < y0) y0 = b.y0
    if (b.x1 > x1) x1 = b.x1
    if (b.y1 > y1) y1 = b.y1
  }
  return {
    box: { x0: Math.max(reg.x0, x0 - pad), y0: Math.max(reg.y0, y0 - pad), x1: Math.min(reg.x1, x1 + pad), y1: Math.min(reg.y1, y1 + pad) },
    symbols,
    buildings: comps.size,
  }
}
