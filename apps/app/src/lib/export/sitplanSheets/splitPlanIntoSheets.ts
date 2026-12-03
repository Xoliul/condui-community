import { buildBuildingModel } from './buildingModel'
import { evaluateAxis, type Candidate } from './cutScoring'
import { createInkProfile } from './inkProfile'
import { mergeSheets } from './mergeSheets'
import { contentOf } from './sheetContent'
import { a0, a1, clamp, EPS, fits, p0, p1, pagesOf, pickOrientation, touches, type Axis, type Ctx, type Sides, type Sym, type Wire } from './sheetContext'
import type { Box, PlanRect, PlanSheet, PlanSheetCut, SheetBox, SheetSplitInput, SheetSplitResult, SheetSplitWeights } from './sheetTypes'

export type {
  BuildingMaskOptions,
  PlanInkGrid,
  PlanRect,
  PlanSegment,
  PlanSheet,
  PlanSheetCut,
  SheetSplitInput,
  SheetSplitResult,
  SheetSplitWeights,
} from './sheetTypes'

/**
 * Splits a large plan into printable sheets.
 *
 * Why: on campus-sized floors a single page prints symbols unreadably small. Once the whole plan
 * no longer fits one readable page, we partition ALL symbols and wires (nothing is dropped or
 * cropped around symbols) with recursive straight cuts placed where the plan is emptiest: gaps
 * between buildings, corridors, white space. Small plans keep exactly one sheet.
 *
 * Buildings are found as enclosed rooms in the ink (see buildingMask.ts). A cut is charged per
 * metre it runs through a building, so cuts go between buildings and otherwise through narrow
 * joints, never through the middle of a wing. A building that is too big for a readable page but
 * fits hardMaxSheet gets one sheet at reduced scale (scaleReduced). Sheets follow symbols: ink
 * alone creates none. A sheet of 3 symbols or fewer joins a neighbouring sheet when the union fits
 * hardMaxSheet, otherwise it is marked `minor`.
 */

const DEFAULT_WEIGHTS: SheetSplitWeights = { symbol: 1000, wire: 25, ink: 1, balance: 5, page: 500, building: 300 }

const toRect = (b: Box): PlanRect => ({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 })

/** Largest plan region per page that keeps symbols readable (printed size = size * page / region >= min). */
export function computeMaxSheetSize(args: {
  printableMm: { width: number; height: number }
  symbolSizePlanUnits: number
  minSymbolMm: number
}): { width: number; height: number } {
  const k = args.symbolSizePlanUnits / args.minSymbolMm
  return { width: args.printableMm.width * k, height: args.printableMm.height * k }
}

function splitRegion(ctx: Ctx, reg: Box, syms: Sym[], wires: Wire[], sides: Sides) {
  if (ctx.aborted) return
  if (++ctx.visited > ctx.maxSheets * 16 + 64) {
    ctx.aborted = true
    return
  }
  const o = ctx.overlap
  const content = contentOf(ctx, reg, syms, wires, ctx.padding)
  if (!content) return // nothing to print here
  const t = content.box
  const emit = (box: Box, reduced: boolean) => {
    ctx.leaves.push({
      x0: box.x0 - (sides.l ? o : 0),
      x1: box.x1 + (sides.r ? o : 0),
      y0: box.y0 - (sides.t ? o : 0),
      y1: box.y1 + (sides.b ? o : 0),
      reduced,
      syms: content.symbols,
      touch: content.buildings,
    })
    if (ctx.leaves.length > ctx.maxSheets * 4 + 16) ctx.aborted = true
  }
  if (fits(ctx, t.x1 - t.x0, t.y1 - t.y0, o)) {
    emit(t, false)
    return
  }
  // Cuts are scored on the extent of symbols and wires (without padding), so a cut always lands
  // strictly between content and both sides keep some: no shaving of empty margins, no chains.
  const raw = contentOf(ctx, reg, syms, wires, 0, false)?.box ?? t
  if (fits(ctx, raw.x1 - raw.x0 + 2 * ctx.padding, raw.y1 - raw.y0 + 2 * ctx.padding, o)) {
    // The symbols fit a readable page; only the buildings they touch stick out. Print the symbols.
    const padded = contentOf(ctx, reg, syms, wires, ctx.padding, false)!.box
    emit(padded, false)
    return
  }
  const { mx, my } = pickOrientation(ctx, raw.x1 - raw.x0, raw.y1 - raw.y0)
  const evaluate = (axis: Axis, limit: number, force = false) => evaluateAxis(ctx, raw, axis, limit, syms, wires, force)
  let cut: Candidate | undefined
  const consider = (c: Candidate | null) => {
    if (!c) return
    const tie = cut !== undefined && Math.abs(c.primary - cut.primary) <= EPS * (1 + cut.primary)
    if (!cut || c.primary < cut.primary - EPS * (1 + cut.primary) || (tie && c.pages > cut.pages)) cut = c
  }
  consider(evaluate('x', mx))
  consider(evaluate('y', my))
  const normal = cut as Candidate | undefined
  if (ctx.buildings && (!normal || normal.buildingMetres > EPS)) {
    // Every normal cut runs through a building. Prefer a gap on an axis that already fits one
    // page (e.g. a shed above a house).
    cut = undefined
    consider(evaluate('x', mx, true))
    consider(evaluate('y', my, true))
    const free = cut as Candidate | undefined
    if (!free || free.buildingMetres > EPS) {
      // No gap: one reduced-scale sheet if the content still prints above the hard minimum.
      const ew = t.x1 - t.x0 + (sides.l ? o : 0) + (sides.r ? o : 0)
      const eh = t.y1 - t.y0 + (sides.t ? o : 0) + (sides.b ? o : 0)
      if (fits(ctx, ew, eh, 0, true)) {
        emit(t, true)
        return
      }
      // The building itself is bigger than the hard page, but its symbols still fit: print those.
      const symbolsOnly = contentOf(ctx, reg, syms, wires, ctx.padding, false)!.box
      if (fits(ctx, symbolsOnly.x1 - symbolsOnly.x0 + (sides.l ? o : 0) + (sides.r ? o : 0), symbolsOnly.y1 - symbolsOnly.y0 + (sides.t ? o : 0) + (sides.b ? o : 0), 0, true)) {
        emit(symbolsOnly, true)
        return
      }
      cut = normal
    }
  }
  let chosen = cut as Candidate | undefined
  if (!chosen) {
    // Cannot happen for valid limits; keep the output finite by halving the longer side.
    const axis: Axis = raw.x1 - raw.x0 >= raw.y1 - raw.y0 ? 'x' : 'y'
    chosen = { axis, position: (a0(raw, axis) + a1(raw, axis)) / 2, symbolsCut: 0, wiresCrossed: 0, inkCost: 0, buildingMetres: 0, primary: 0, pages: 2 }
  }
  const { axis, position } = chosen
  const record: PlanSheetCut = {
    axis,
    position,
    symbolsCut: chosen.symbolsCut,
    wiresCrossed: chosen.wiresCrossed,
    inkCost: chosen.inkCost,
    buildingMetres: chosen.buildingMetres,
  }
  ctx.cuts.push({ cut: record, region: raw })
  const first: Box = axis === 'x' ? { ...reg, x1: position } : { ...reg, y1: position }
  const second: Box = axis === 'x' ? { ...reg, x0: position } : { ...reg, y0: position }
  const sidesA: Sides = axis === 'x' ? { ...sides, r: true } : { ...sides, b: true }
  const sidesB: Sides = axis === 'x' ? { ...sides, l: true } : { ...sides, t: true }
  const part = (r: Box, sd: Sides) =>
    splitRegion(ctx, r, syms.filter((x) => touches(x, r)), wires.filter((x) => touches(x, r)), sd)
  part(first, sidesA)
  part(second, sidesB)
}

function crossesInterior(sheet: Box, cut: PlanSheetCut, region: Box): boolean {
  const axis = cut.axis
  return (
    cut.position > a0(sheet, axis) + EPS &&
    cut.position < a1(sheet, axis) - EPS &&
    Math.min(p1(sheet, axis), p1(region, axis)) - Math.max(p0(sheet, axis), p0(region, axis)) > EPS
  )
}

/** Even n x m tiles over the area (with overlap); tiles without any symbol or wire are dropped. */
function uniformGrid(ctx: Ctx, area: Box, syms: Box[], wires: Box[]): SheetBox[] {
  const w = area.x1 - area.x0
  const h = area.y1 - area.y0
  const { mx, my } = pickOrientation(ctx, w, h)
  const nx = pagesOf(w, mx)
  const ny = pagesOf(h, my)
  const tw = w / nx
  const th = h / ny
  const occupied = new Uint8Array(nx * ny)
  const mark = (b: Box) => {
    const i0 = tw > 0 ? clamp(Math.floor((b.x0 - area.x0) / tw), 0, nx - 1) : 0
    const i1 = tw > 0 ? clamp(Math.ceil((b.x1 - area.x0) / tw) - 1, i0, nx - 1) : 0
    const j0 = th > 0 ? clamp(Math.floor((b.y0 - area.y0) / th), 0, ny - 1) : 0
    const j1 = th > 0 ? clamp(Math.ceil((b.y1 - area.y0) / th) - 1, j0, ny - 1) : 0
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) occupied[j * nx + i] = 1
  }
  syms.forEach(mark)
  wires.forEach(mark)
  const o = ctx.overlap
  const tiles: SheetBox[] = []
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!occupied[j * nx + i]) continue
      tiles.push({
        x0: area.x0 + i * tw - (i > 0 ? o : 0),
        x1: area.x0 + (i + 1) * tw + (i < nx - 1 ? o : 0),
        y0: area.y0 + j * th - (j > 0 ? o : 0),
        y1: area.y0 + (j + 1) * th + (j < ny - 1 ? o : 0),
      })
    }
  }
  return tiles
}

/** Top-to-bottom rows, left-to-right within a row; sheets starting within half a row height share a row. */
function readingOrder<T extends Box>(boxes: T[]): T[] {
  const sorted = [...boxes].sort((p, q) => p.y0 - q.y0 || p.x0 - q.x0 || p.y1 - q.y1 || p.x1 - q.x1)
  const rows: { anchor: number; minH: number; items: T[] }[] = []
  for (const b of sorted) {
    const row = rows[rows.length - 1]
    const height = b.y1 - b.y0
    if (row && b.y0 - row.anchor < 0.5 * Math.min(row.minH, height)) {
      row.items.push(b)
      row.minH = Math.min(row.minH, height)
    } else rows.push({ anchor: b.y0, minH: height, items: [b] })
  }
  return rows.flatMap((r) => r.items.sort((p, q) => p.x0 - q.x0 || p.y0 - q.y0 || p.x1 - q.x1 || p.y1 - q.y1))
}

function finish(boxes: SheetBox[], symbols: Box[], cuts: PlanSheetCut[], split: boolean, fallback: SheetSplitResult['fallback']): SheetSplitResult {
  const sheets: PlanSheet[] = readingOrder(boxes).map((b, index) => {
    let symbolCount = 0
    for (const s of symbols) {
      const cx = (s.x0 + s.x1) / 2
      const cy = (s.y0 + s.y1) / 2
      if (cx >= b.x0 - EPS && cx <= b.x1 + EPS && cy >= b.y0 - EPS && cy <= b.y1 + EPS) symbolCount++
    }
    return { index, rect: toRect(b), symbolCount, scaleReduced: b.reduced === true, minor: split && (b.syms ?? 99) <= 3 }
  })
  return { sheets, cuts, split, fallback }
}

export function splitPlanIntoSheets(input: SheetSplitInput): SheetSplitResult {
  const overlap = Math.max(0, input.overlap ?? 0)
  const { width: mw, height: mh } = input.maxSheet
  if (!(mw - 2 * overlap > 0) || !(mh - 2 * overlap > 0)) throw new RangeError('maxSheet must be larger than twice the overlap')
  const unitsPerMeter = input.unitsPerMeter ?? 100
  const symbolBoxes: Box[] = input.symbols.map((r) => ({ x0: r.x, y0: r.y, x1: r.x + r.width, y1: r.y + r.height }))
  // The area also covers every symbol so the centre-coverage guarantee holds for sloppy bounds.
  const area: Box = { x0: input.bounds.x, y0: input.bounds.y, x1: input.bounds.x + input.bounds.width, y1: input.bounds.y + input.bounds.height }
  for (const s of symbolBoxes) {
    area.x0 = Math.min(area.x0, s.x0)
    area.y0 = Math.min(area.y0, s.y0)
    area.x1 = Math.max(area.x1, s.x1)
    area.y1 = Math.max(area.y1, s.y1)
  }
  const ctx: Ctx = {
    mw,
    mh,
    hw: Math.max(mw, input.hardMaxSheet?.width ?? mw * 1.6),
    hh: Math.max(mh, input.hardMaxSheet?.height ?? mh * 1.6),
    unitsPerMeter,
    overlap,
    padding: Math.max(0, input.padding ?? 0),
    maxSheets: Math.max(1, input.maxSheets ?? 64),
    ink: input.ink ? createInkProfile(input.ink) : null,
    buildings: null,
    buildingBoxes: [],
    weights: { ...DEFAULT_WEIGHTS, ...input.weights },
    leaves: [],
    visited: 0,
    cuts: [],
    aborted: false,
  }
  // Today's behaviour: a plan that prints readably on one page, or has no symbols, stays one sheet.
  if (fits(ctx, area.x1 - area.x0, area.y1 - area.y0, 0) || symbolBoxes.length === 0) return finish([area], symbolBoxes, [], false, 'none')

  const model = buildBuildingModel(input.ink, input.blocks ?? [], symbolBoxes, area, input.attachDistance ?? unitsPerMeter, { ...input.building, unitsPerMeter }, { w: ctx.hw, h: ctx.hh })
  ctx.buildings = model.profile
  ctx.buildingBoxes = model.boxes
  const symbols: Sym[] = symbolBoxes.map((b, i) => ({ ...b, comp: model.symbolComp[i]! }))
  const wires: Wire[] = (input.wires ?? []).map((s) => ({
    x0: Math.min(s.x1, s.x2),
    x1: Math.max(s.x1, s.x2),
    y0: Math.min(s.y1, s.y2),
    y1: Math.max(s.y1, s.y2),
    ax: s.x1,
    ay: s.y1,
    bx: s.x2,
    by: s.y2,
    comp: Math.max(model.labelAt(s.x1, s.y1), model.labelAt(s.x2, s.y2)),
  }))

  splitRegion(ctx, area, symbols, wires, { l: false, r: false, t: false, b: false })
  if (ctx.aborted) return finish(uniformGrid(ctx, area, symbols, wires), symbolBoxes, [], true, 'uniform-grid')
  const merged = mergeSheets(ctx.leaves, { w: ctx.mw, h: ctx.mh }, { w: ctx.hw, h: ctx.hh })
  if (merged.length > ctx.maxSheets) return finish(uniformGrid(ctx, area, symbols, wires), symbolBoxes, [], true, 'uniform-grid')
  // A cut that now runs through a merged sheet is no longer a cut.
  const cuts = ctx.cuts.filter(({ cut, region }) => !merged.some((m) => crossesInterior(m, cut, region))).map(({ cut }) => cut)
  return finish(merged, symbolBoxes, cuts, true, 'none')
}
