/**
 * Placement of a situation-plan page: the one computation that decides the page orientation, the
 * page margin, and the scale and offset the plan is drawn at. The decision (margin and split) and the
 * composer share its result, so the printed symbol size that was checked is the one that prints.
 *
 * The plan is fitted against the real obstacles of the page (the title's ink box, the QR code and the
 * info box) using a coarse occupancy grid of what the plan actually draws, so a plan whose
 * bottom-right corner is empty may extend beside the info box instead of stopping above a full-width
 * band. Everything is deterministic.
 */

import { INFO_BLOCK_HEIGHT, INFO_BLOCK_TOTAL_WIDTH } from '@/lib/infoBlockLayout'
import {
  DENSE_EENDRAAD_INFO_BLOCK_SCALE,
  getEendraadInfoBlockObstacleMm,
  getEendraadTitleInkBoxMm,
  getPanelTitleHeightMm,
  getPdfContentHeightMm,
  INFO_BLOCK_GAP_MM,
  getReferenceLinkLayoutMm,
} from './pdfPageLayout'
import { EENDRAAD_MIN_SYMBOL_MM } from './slicing/eendraadSlicing'
import { COMPACT_PAGE_MARGIN_MM, getPageDimensions, PAGE_MARGIN, type ExportPaperSize } from './pageSizes'
import { getPageScaleRulerBoxMm } from './sitplanScaleRuler'
import type { PlanInkGrid, PlanRect } from './sitplanSheets/sheetTypes'
import type { ExportPageChrome, SitplanPagePlacement } from './types'

/**
 * A plan page keeps the usual margin and info box only when its symbols print at least this large
 * there (the same 5 mm baseline a one-wire board uses); below it the page gets the compact chrome.
 */
export const SITPLAN_COMPACT_CHROME_BELOW_MM = EENDRAAD_MIN_SYMBOL_MM

/** Ink density above which a cell counts as drawn. */
const OCCUPIED_INK = 0.03
/** The scale search lowers the scale by this factor per step. */
const SCALE_STEP = 0.996
/** Offsets tried per axis, as a share of the free room; the most central first. */
const OFFSET_FRACTIONS = [0.5, 0.375, 0.625, 0.25, 0.75, 0.125, 0.875, 0, 1]
const OFFSET_ORDER = OFFSET_FRACTIONS.flatMap((fx) => OFFSET_FRACTIONS.map((fy) => ({ fx, fy }))).sort(
  (a, b) => Math.abs(a.fx - 0.5) + Math.abs(a.fy - 0.5) - (Math.abs(b.fx - 0.5) + Math.abs(b.fy - 0.5))
)

export interface MmRect {
  x: number
  y: number
  width: number
  height: number
}

/** Which cells of a plan region are drawn, with a summed-area table for constant-time queries. */
export interface OccupancyGrid {
  originX: number
  originY: number
  cellSize: number
  cols: number
  rows: number
  /** (cols + 1) x (rows + 1) cumulative counts of occupied cells. */
  sums: Int32Array
}

function buildSums(cols: number, rows: number, occupied: Uint8Array): Int32Array {
  const stride = cols + 1
  const sums = new Int32Array(stride * (rows + 1))
  for (let r = 0; r < rows; r++) {
    let rowTotal = 0
    for (let c = 0; c < cols; c++) {
      rowTotal += occupied[r * cols + c]!
      sums[(r + 1) * stride + c + 1] = sums[r * stride + c + 1]! + rowTotal
    }
  }
  return sums
}

/** Grid where every cell is occupied: the plan's bounding box, used when its drawing cannot be measured. */
export function createFullOccupancyGrid(bounds: PlanRect): OccupancyGrid {
  const cellSize = Math.max(bounds.width, bounds.height) || 1
  return { originX: bounds.x, originY: bounds.y, cellSize, cols: 1, rows: 1, sums: buildSums(1, 1, new Uint8Array([1])) }
}

/** Occupancy of an ink raster plus extra rectangles (symbols, catalog graphics), in plan units. */
export function createOccupancyGrid(ink: PlanInkGrid, rects: PlanRect[]): OccupancyGrid {
  const { cols, rows, cellSize, originX, originY } = ink
  const occupied = new Uint8Array(cols * rows)
  for (let i = 0; i < occupied.length; i++) if (ink.values[i]! >= OCCUPIED_INK) occupied[i] = 1
  for (const rect of rects) {
    const c0 = Math.max(0, Math.floor((rect.x - originX) / cellSize))
    const c1 = Math.min(cols - 1, Math.ceil((rect.x + rect.width - originX) / cellSize) - 1)
    const r0 = Math.max(0, Math.floor((rect.y - originY) / cellSize))
    const r1 = Math.min(rows - 1, Math.ceil((rect.y + rect.height - originY) / cellSize) - 1)
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) occupied[r * cols + c] = 1
  }
  return { originX, originY, cellSize, cols, rows, sums: buildSums(cols, rows, occupied) }
}

/**
 * Bounding box of the occupied cells, in plan units: what the plan really draws, without the padding
 * and hit areas that the scene bounds include. Null when nothing is occupied.
 */
export function getInkExtent(grid: OccupancyGrid): PlanRect | null {
  const stride = grid.cols + 1
  const total = (c0: number, r0: number, c1: number, r1: number) =>
    grid.sums[r1 * stride + c1]! - grid.sums[r0 * stride + c1]! - grid.sums[r1 * stride + c0]! + grid.sums[r0 * stride + c0]!
  if (total(0, 0, grid.cols, grid.rows) === 0) return null
  let c0 = 0
  while (total(c0, 0, c0 + 1, grid.rows) === 0) c0++
  let c1 = grid.cols
  while (total(c1 - 1, 0, c1, grid.rows) === 0) c1--
  let r0 = 0
  while (total(0, r0, grid.cols, r0 + 1) === 0) r0++
  let r1 = grid.rows
  while (total(0, r1 - 1, grid.cols, r1) === 0) r1--
  return {
    x: grid.originX + c0 * grid.cellSize,
    y: grid.originY + r0 * grid.cellSize,
    width: (c1 - c0) * grid.cellSize,
    height: (r1 - r0) * grid.cellSize,
  }
}

/** The part of `bounds` that is drawn: the ink extent clipped to it, or `bounds` when it cannot be measured. */
function drawnBounds(bounds: PlanRect, grid: OccupancyGrid): PlanRect {
  const ink = getInkExtent(grid)
  if (!ink) return bounds
  const x = Math.max(bounds.x, ink.x)
  const y = Math.max(bounds.y, ink.y)
  const right = Math.min(bounds.x + bounds.width, ink.x + ink.width)
  const bottom = Math.min(bounds.y + bounds.height, ink.y + ink.height)
  return right > x && bottom > y ? { x, y, width: right - x, height: bottom - y } : bounds
}

/** Whether any occupied cell touches `rect` (plan units). */
export function isOccupiedIn(grid: OccupancyGrid, rect: PlanRect): boolean {
  const c0 = Math.max(0, Math.floor((rect.x - grid.originX) / grid.cellSize))
  const c1 = Math.min(grid.cols, Math.ceil((rect.x + rect.width - grid.originX) / grid.cellSize))
  const r0 = Math.max(0, Math.floor((rect.y - grid.originY) / grid.cellSize))
  const r1 = Math.min(grid.rows, Math.ceil((rect.y + rect.height - grid.originY) / grid.cellSize))
  if (c1 <= c0 || r1 <= r0) return false
  const stride = grid.cols + 1
  const total = grid.sums[r1 * stride + c1]! - grid.sums[r0 * stride + c1]! - grid.sums[r1 * stride + c0]! + grid.sums[r0 * stride + c0]!
  return total > 0
}

export interface FitPlanInput {
  bounds: PlanRect
  grid: OccupancyGrid
  orientation: 'landscape' | 'portrait'
  marginMm: number
  /** Page areas the drawing must keep `gapMm` away from (mm on the page). */
  obstacles: MmRect[]
  gapMm?: number
  paperSize?: ExportPaperSize
  /** The scale the old full-width bands gave; the fit never goes below it. */
  legacy: { scale: number; x: number; y: number }
}

export interface FittedPlan {
  scale: number
  xMm: number
  yMm: number
  /** True when the real-obstacle search found nothing better and the old placement is used. */
  legacy: boolean
}

/**
 * Largest scale at which no drawn cell of the plan touches an obstacle, with its offset. The plan
 * always stays inside the margins.
 */
export function fitPlanToPage(input: FitPlanInput): FittedPlan {
  const { bounds, grid, orientation, marginMm, legacy } = input
  const gap = input.gapMm ?? INFO_BLOCK_GAP_MM
  const page = getPageDimensions(orientation, input.paperSize)
  const areaW = page.width - 2 * marginMm
  const areaH = page.height - 2 * marginMm
  const sMax = Math.min(areaW / bounds.width, areaH / bounds.height)
  const keepOut = input.obstacles.map((o) => ({ x: o.x - gap, y: o.y - gap, width: o.width + 2 * gap, height: o.height + 2 * gap }))
  for (let scale = sMax; scale > legacy.scale; scale *= SCALE_STEP) {
    const freeX = areaW - bounds.width * scale
    const freeY = areaH - bounds.height * scale
    for (const { fx, fy } of OFFSET_ORDER) {
      const xMm = marginMm + freeX * fx
      const yMm = marginMm + freeY * fy
      const clear = keepOut.every((o) => {
        const plan = {
          x: bounds.x + (o.x - xMm) / scale,
          y: bounds.y + (o.y - yMm) / scale,
          width: o.width / scale,
          height: o.height / scale,
        }
        return !isOccupiedIn(grid, plan)
      })
      if (clear) return { scale, xMm, yMm, legacy: false }
    }
  }
  return { scale: legacy.scale, xMm: legacy.x, yMm: legacy.y, legacy: true }
}

export interface PlacementChromeInput {
  /** Page title (drawn top-left), when the page has one. */
  title?: string | null
  chrome?: ExportPageChrome
  /** Info box size relative to the usual one; defaults to 1. */
  infoBlockScale?: number
  /** The page shows a scale ruler (the plan's scale is known), which the plan keeps clear of. */
  scaleRuler?: boolean
}

/** Title ink box, QR code, info box and scale ruler of a sitplan page at this orientation and margin. */
export function getSitplanPageObstaclesMm(
  orientation: 'landscape' | 'portrait',
  marginMm: number,
  { title, chrome, infoBlockScale = 1, scaleRuler }: PlacementChromeInput
): MmRect[] {
  const paperSize = chrome?.paperSize ?? 'A4'
  const page = getPageDimensions(orientation, paperSize)
  const obstacles: MmRect[] = [
    getEendraadInfoBlockObstacleMm(
      orientation,
      chrome?.infoBlockNativeWidth ?? INFO_BLOCK_TOTAL_WIDTH,
      paperSize,
      chrome?.infoBlockNativeHeight ?? INFO_BLOCK_HEIGHT,
      infoBlockScale,
      marginMm
    ),
  ]
  if (title) {
    const ink = getEendraadTitleInkBoxMm(title, paperSize, marginMm)
    obstacles.push({ ...ink, width: Math.min(ink.width, page.width - 2 * marginMm) })
  }
  if (chrome?.hasReferenceLink) {
    // The composer draws the QR block from this same layout, so the obstacle is its real ink.
    obstacles.push({ ...getReferenceLinkLayoutMm(page.width, marginMm, paperSize).ink })
  }
  if (scaleRuler) {
    obstacles.push(
      getPageScaleRulerBoxMm(
        orientation,
        marginMm,
        { nativeWidth: chrome?.infoBlockNativeWidth ?? INFO_BLOCK_TOTAL_WIDTH, nativeHeight: chrome?.infoBlockNativeHeight ?? INFO_BLOCK_HEIGHT, scale: infoBlockScale },
        paperSize
      )
    )
  }
  return obstacles
}

/** Placement of the old full-width bands: the plan centred in what is left above the info box. */
function legacyPlacement(
  bounds: PlanRect,
  orientation: 'landscape' | 'portrait',
  marginMm: number,
  { title, chrome, infoBlockScale }: PlacementChromeInput
): { scale: number; x: number; y: number } {
  const paperSize = chrome?.paperSize ?? 'A4'
  const page = getPageDimensions(orientation, paperSize)
  const contentW = page.width - 2 * marginMm
  const contentH = getPdfContentHeightMm(orientation, {
    hasInfoBlock: true,
    hasPanelTitle: Boolean(title),
    infoBlockNativeWidth: chrome?.infoBlockNativeWidth,
    infoBlockNativeHeight: chrome?.infoBlockNativeHeight,
    marginMm,
    infoBlockScale,
    paperSize,
  })
  const scale = Math.min(contentW / bounds.width, contentH / bounds.height)
  const titleBand = title ? getPanelTitleHeightMm(paperSize) : 0
  return {
    scale,
    x: marginMm + (contentW - bounds.width * scale) / 2,
    y: marginMm + titleBand + (contentH - bounds.height * scale) / 2,
  }
}

export interface ChoosePlacementInput extends PlacementChromeInput {
  bounds: PlanRect
  grid: OccupancyGrid
  /** Symbol edge length in plan units; 0 when the page has no symbols. */
  symbolSizePlanUnits: number
  /** Smallest printed symbol edge that keeps the usual chrome (see `SITPLAN_COMPACT_CHROME_BELOW_MM`). */
  minSymbolMm: number
  /** Margin to use; omit to decide the chrome (usual, or compact when the symbols would print below the minimum). */
  marginMm?: number
}

function bestOrientation(input: ChoosePlacementInput, marginMm: number, infoBlockScale: number): SitplanPagePlacement {
  const chromeInput = { ...input, infoBlockScale }
  const { bounds, grid } = input
  // The scene bounds are padded; fit what is drawn, and report the offset of the scene origin.
  const drawn = drawnBounds(bounds, grid)
  const aspect: 'landscape' | 'portrait' = drawn.width > drawn.height ? 'landscape' : 'portrait'
  const candidates = (['landscape', 'portrait'] as const).map((orientation) => {
    const old = legacyPlacement(bounds, orientation, marginMm, chromeInput)
    const fit = fitPlanToPage({
      bounds: drawn,
      grid,
      orientation,
      marginMm,
      paperSize: input.chrome?.paperSize,
      obstacles: getSitplanPageObstaclesMm(orientation, marginMm, chromeInput),
      legacy: { scale: old.scale, x: old.x + (drawn.x - bounds.x) * old.scale, y: old.y + (drawn.y - bounds.y) * old.scale },
    })
    return {
      orientation,
      fit: { ...fit, xMm: fit.xMm - (drawn.x - bounds.x) * fit.scale, yMm: fit.yMm - (drawn.y - bounds.y) * fit.scale },
    }
  })
  const [first, second] = candidates[0]!.orientation === aspect ? candidates : [candidates[1]!, candidates[0]!]
  const best = second!.fit.scale > first!.fit.scale * (1 + 1e-9) ? second! : first!
  return {
    orientation: best.orientation,
    marginMm,
    infoBlockScale,
    scale: best.fit.scale,
    xMm: best.fit.xMm,
    yMm: best.fit.yMm,
    symbolMm: best.fit.scale * input.symbolSizePlanUnits,
  }
}

/**
 * The placement a page prints with: the better orientation at the usual margin and info box when its
 * symbols meet the minimum printed size there, otherwise the same search with the compact chrome
 * (8 mm margin and the info box at the dense one-wire scale). A caller that already decided the chrome
 * passes `marginMm` (and `infoBlockScale`) and gets that chrome.
 */
export function choosePagePlacement(input: ChoosePlacementInput): SitplanPagePlacement {
  if (input.marginMm !== undefined) return bestOrientation(input, input.marginMm, input.infoBlockScale ?? 1)
  const usual = bestOrientation(input, PAGE_MARGIN, 1)
  if (!(input.symbolSizePlanUnits > 0) || usual.symbolMm >= input.minSymbolMm) return usual
  return bestOrientation(input, COMPACT_PAGE_MARGIN_MM, DENSE_EENDRAAD_INFO_BLOCK_SCALE)
}

/** The orientation a scene's page is created in: the placement's, else the scene's preference or its aspect. */
export function resolveScenePageOrientation(scene: {
  kind: string
  bounds: { width: number; height: number }
  preferredOrientation?: 'portrait' | 'landscape'
  sitplanPlacement?: SitplanPagePlacement
}): 'landscape' | 'portrait' {
  if (scene.sitplanPlacement) return scene.sitplanPlacement.orientation
  if (scene.kind === 'eendraad' || scene.preferredOrientation === 'landscape') return 'landscape'
  return scene.bounds.width > scene.bounds.height ? 'landscape' : 'portrait'
}
