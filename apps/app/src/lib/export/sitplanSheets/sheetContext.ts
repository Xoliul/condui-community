import type { InkProfile } from './inkProfile'
import type { Box, PlanSheetCut, SheetBox, SheetSplitWeights } from './sheetTypes'

export type Axis = 'x' | 'y'
/** A symbol box and the building it belongs to (-1 for none). */
export interface Sym extends Box {
  comp: number
}
export interface Wire extends Box {
  ax: number
  ay: number
  bx: number
  by: number
  comp: number
}
export interface Sides {
  l: boolean
  r: boolean
  t: boolean
  b: boolean
}
export interface Ctx {
  /** maxSheet (readable) and hardMaxSheet (absolute minimum symbol size). */
  mw: number
  mh: number
  hw: number
  hh: number
  unitsPerMeter: number
  overlap: number
  padding: number
  maxSheets: number
  /** Dark-line profile of the plan background. */
  ink: InkProfile | null
  /** Profile of the building mask. */
  buildings: InkProfile | null
  buildingBoxes: Box[]
  weights: SheetSplitWeights
  leaves: SheetBox[]
  visited: number
  cuts: { cut: PlanSheetCut; region: Box }[]
  aborted: boolean
}

export const EPS = 1e-9

export const a0 = (b: Box, axis: Axis) => (axis === 'x' ? b.x0 : b.y0)
export const a1 = (b: Box, axis: Axis) => (axis === 'x' ? b.x1 : b.y1)
export const p0 = (b: Box, axis: Axis) => (axis === 'x' ? b.y0 : b.x0)
export const p1 = (b: Box, axis: Axis) => (axis === 'x' ? b.y1 : b.x1)
export const pagesOf = (len: number, limit: number) => Math.max(1, Math.ceil(len / limit - EPS))
export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)
export const touches = (b: Box, r: Box) => b.x1 >= r.x0 && b.x0 <= r.x1 && b.y1 >= r.y0 && b.y0 <= r.y1

/** Region fits one page, as-is or rotated 90 degrees, including the overlap margin on both sides. */
export function fits(ctx: Ctx, w: number, h: number, margin: number, hard = false): boolean {
  const mw = (hard ? ctx.hw : ctx.mw) - 2 * margin + EPS
  const mh = (hard ? ctx.hh : ctx.mh) - 2 * margin + EPS
  return (w <= mw && h <= mh) || (w <= mh && h <= mw)
}

/** Page limits (effective, minus overlap) for the orientation that needs the fewest pages. */
export function pickOrientation(ctx: Ctx, w: number, h: number): { mx: number; my: number } {
  const mw = ctx.mw - 2 * ctx.overlap
  const mh = ctx.mh - 2 * ctx.overlap
  const asIs = pagesOf(w, mw) * pagesOf(h, mh)
  const rotated = pagesOf(w, mh) * pagesOf(h, mw)
  return rotated < asIs ? { mx: mh, my: mw } : { mx: mw, my: mh }
}
