/**
 * Fits several one-wire boards, each complete, on one A3 sheet.
 *
 * Every board gets the same scale. Boards keep their order and are arranged in rows; the
 * arrangement with the largest symbols wins. The painted pieces of each board (not its whole
 * rectangle) must clear the QR code and the info box, so a board may reach beside them.
 * Works from the layout alone: the dialog's page count and symbol sizes are the PDF's.
 */

import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import {
  DENSE_EENDRAAD_INFO_BLOCK_SCALE,
  getEendraadInfoBlockObstacleMm,
  getEendraadTitleReserveWidthMm,
  getReferenceLinkLayoutMm,
  INFO_BLOCK_GAP_MM,
} from '../pdfPageLayout'
import { getChromeScale, getPageDimensions, resolvePageMarginMm, type ExportPaperSize } from '../pageSizes'
import { buildEendraadPaintModel, type PaintRect } from './eendraadPaintRegions'
import { EENDRAAD_MAX_SCALE_MM_PER_PX, EENDRAAD_SYMBOL_ARTWORK_PX, getBoardPackBounds, meetsMinimumSymbolSize } from './eendraadSlicing'

/**
 * Below this printed symbol size a shared sheet is unreadable; each board then gets its own
 * sheet. Half the size the dialog warns about, which it keeps doing down to this floor.
 */
export const EENDRAAD_SHEET_MIN_SYMBOL_MM = 2.5

const SHEET_PAPER: ExportPaperSize = 'A3'
const ROW_GAP_MM = 5
const COLUMN_GAP_MM = 6
/** Free height goes between the rows, up to this much each. */
const MAX_EXTRA_ROW_GAP_MM = 15
const TITLE_GAP_MM = 1.5
/** Every row arrangement is tried up to this many boards; beyond it only even rows. */
const MAX_BOARDS_FOR_ALL_ROWS = 10

/** Sizes of a board title, as `pdfComposer` draws the page title. */
export const SHEET_TITLE_FONT_MM = 3.5 * getChromeScale(SHEET_PAPER)
export const SHEET_TITLE_BASELINE_MM = 4 * getChromeScale(SHEET_PAPER)
export const SHEET_TITLE_LINE_STEP_EM = 1.15

export interface SheetBoardInput {
  panelLayout: BottomUpPanelLayout
  title: string
  freeNotes: readonly PaintRect[]
}

export interface SheetBoardPlacement {
  panelLayout: BottomUpPanelLayout
  /** Scene rectangle of the board's drawing. */
  bounds: PaintRect
  /** Top-left corner of the title row above the drawing. */
  titleXMm: number
  titleYMm: number
  /** Top-left corner of `bounds` on the page. */
  xMm: number
  yMm: number
}

export interface EendraadSheetLayout {
  /** Page mm per scene px, the same for every board. */
  scale: number
  marginMm: number
  infoBlockScale: number
  boards: SheetBoardPlacement[]
}

interface MeasuredBoard {
  input: SheetBoardInput
  bounds: PaintRect
  /** Painted pieces relative to `bounds`. */
  rects: PaintRect[]
  titleWidthMm: number
  titleHeightMm: number
}

function measureBoard(input: SheetBoardInput): MeasuredBoard | null {
  const { panelLayout, title } = input
  const { packBounds, freeNotes } = getBoardPackBounds(panelLayout, { ...panelLayout.frame, space: 'scene' }, input.freeNotes)
  const model = buildEendraadPaintModel(panelLayout, null, null, freeNotes)
  const painted = [...model.regions, ...model.notes.map((note) => note.rect)]
  if (painted.length === 0) return null
  const left = Math.min(...painted.map((rect) => rect.x))
  const right = Math.max(...painted.map((rect) => rect.x + rect.width))
  const x = Math.min(left, packBounds.x)
  const bounds = {
    x,
    y: model.top,
    width: Math.max(right, packBounds.x + packBounds.width) - x,
    height: model.bottom - model.top,
  }
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite)) return null
  const extraLines = title.split('\n').length - 1
  return {
    input,
    bounds,
    rects: painted.map((rect) => ({ ...rect, x: rect.x - bounds.x, y: rect.y - bounds.y })),
    titleWidthMm: getEendraadTitleReserveWidthMm(title, SHEET_PAPER),
    titleHeightMm:
      SHEET_TITLE_BASELINE_MM + extraLines * SHEET_TITLE_FONT_MM * SHEET_TITLE_LINE_STEP_EM +
      SHEET_TITLE_FONT_MM * 0.22 + TITLE_GAP_MM,
  }
}

/** Every way to break the boards into rows without changing their order, as row lengths. */
function getRowArrangements(count: number): number[][] {
  if (count > MAX_BOARDS_FOR_ALL_ROWS) {
    return Array.from({ length: count }, (_, index) => {
      const perRow = index + 1
      return Array.from({ length: Math.ceil(count / perRow) }, (_row, row) => Math.min(perRow, count - row * perRow))
    })
  }
  const arrangements: number[][] = []
  for (let breaks = 0; breaks < 1 << (count - 1); breaks++) {
    const rows = [1]
    for (let index = 1; index < count; index++) {
      if (breaks & (1 << (index - 1))) rows.push(1)
      else rows[rows.length - 1]!++
    }
    arrangements.push(rows)
  }
  return arrangements
}

interface SheetFrame {
  marginMm: number
  widthMm: number
  heightMm: number
  obstacles: PaintRect[]
}

function getSheetFrame(boards: MeasuredBoard[], marginMm: number, infoBlockScale: number): SheetFrame {
  const page = getPageDimensions('landscape', SHEET_PAPER)
  const infoBlock = boards
    .flatMap((board) => board.input.panelLayout.layoutBlocks ?? [])
    .find((block) => block.kind === 'info-block')
  const info = getEendraadInfoBlockObstacleMm(
    'landscape', infoBlock?.width, SHEET_PAPER, infoBlock?.height, infoBlockScale, marginMm)
  const grown = (rect: PaintRect) => ({
    x: rect.x - INFO_BLOCK_GAP_MM,
    y: rect.y - INFO_BLOCK_GAP_MM,
    width: rect.width + 2 * INFO_BLOCK_GAP_MM,
    height: rect.height + 2 * INFO_BLOCK_GAP_MM,
  })
  return {
    marginMm,
    widthMm: page.width - 2 * marginMm,
    heightMm: page.height - 2 * marginMm,
    obstacles: [grown(info), grown(getReferenceLinkLayoutMm(page.width, marginMm, SHEET_PAPER).ink)],
  }
}

function overlaps(a: PaintRect, b: PaintRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

interface PlacedBoard {
  board: MeasuredBoard
  x: number
  /** Top of the title row. */
  top: number
  y: number
}

/** Boards placed at one scale, or null when they leave the sheet or touch the QR code or info box. */
function placeRows(
  rows: MeasuredBoard[][], scale: number, frame: SheetFrame, offsetXMm = 0, extraGapMm = 0,
): { placed: PlacedBoard[]; widthMm: number; heightMm: number } | null {
  const placed: PlacedBoard[] = []
  let top = frame.marginMm
  let widthMm = 0
  for (const row of rows) {
    const titleHeight = Math.max(...row.map((board) => board.titleHeightMm))
    let x = frame.marginMm + offsetXMm
    for (const board of row) {
      placed.push({ board, x, top, y: top + titleHeight })
      x += Math.max(board.bounds.width * scale, board.titleWidthMm) + COLUMN_GAP_MM
    }
    widthMm = Math.max(widthMm, x - COLUMN_GAP_MM - frame.marginMm - offsetXMm)
    top += titleHeight + Math.max(...row.map((board) => board.bounds.height)) * scale + ROW_GAP_MM + extraGapMm
  }
  const heightMm = top - ROW_GAP_MM - extraGapMm - frame.marginMm
  if (widthMm + offsetXMm > frame.widthMm + 1e-6 || heightMm > frame.heightMm + 1e-6) return null
  for (const { board, x, top: titleTop, y } of placed) {
    const whole = { x, y: titleTop, width: Math.max(board.bounds.width * scale, board.titleWidthMm), height: y - titleTop + board.bounds.height * scale }
    for (const obstacle of frame.obstacles) {
      if (!overlaps(whole, obstacle)) continue
      if (overlaps({ x, y: titleTop, width: board.titleWidthMm, height: board.titleHeightMm }, obstacle)) return null
      for (const rect of board.rects) {
        const onPage = { x: x + rect.x * scale, y: y + rect.y * scale, width: rect.width * scale, height: rect.height * scale }
        if (overlaps(onPage, obstacle)) return null
      }
    }
  }
  return { placed, widthMm, heightMm }
}

/** Largest scale this arrangement could have if nothing stood in its way. */
function getScaleCeiling(rows: MeasuredBoard[][], frame: SheetFrame): number {
  let heightLeft = frame.heightMm - ROW_GAP_MM * (rows.length - 1)
  let heightPx = 0
  let ceiling = EENDRAAD_MAX_SCALE_MM_PER_PX
  for (const row of rows) {
    heightLeft -= Math.max(...row.map((board) => board.titleHeightMm))
    heightPx += Math.max(...row.map((board) => board.bounds.height))
    const widthPx = row.reduce((sum, board) => sum + board.bounds.width, 0)
    ceiling = Math.min(ceiling, (frame.widthMm - COLUMN_GAP_MM * (row.length - 1)) / widthPx)
  }
  return Math.min(ceiling, heightLeft / heightPx)
}

/** Largest scale at which the arrangement fits, searched downwards to `floor`. */
function solveScale(rows: MeasuredBoard[][], frame: SheetFrame, ceiling: number, floor: number): number | null {
  if (ceiling < floor) return null
  let failed: number | null = null
  for (let scale = ceiling; scale >= floor; scale *= 0.98) {
    if (!placeRows(rows, scale, frame)) {
      failed = scale
      continue
    }
    let fits = scale
    for (let step = 0; failed != null && step < 12; step++) {
      const middle = (fits + failed) / 2
      if (placeRows(rows, middle, frame)) fits = middle
      else failed = middle
    }
    return fits
  }
  return null
}

function fitAtMargin(boards: MeasuredBoard[], marginMm: number, infoBlockScale: number): EendraadSheetLayout | null {
  const frame = getSheetFrame(boards, marginMm, infoBlockScale)
  const arrangements = getRowArrangements(boards.length)
    .map((lengths) => {
      let start = 0
      const rows = lengths.map((length) => boards.slice(start, (start += length)))
      return { rows, ceiling: getScaleCeiling(rows, frame) }
    })
    .sort((a, b) => b.ceiling - a.ceiling)
  let best: { rows: MeasuredBoard[][]; scale: number } | null = null
  const floor = EENDRAAD_SHEET_MIN_SYMBOL_MM / EENDRAAD_SYMBOL_ARTWORK_PX
  for (const { rows, ceiling } of arrangements) {
    if (best && ceiling <= best.scale + 1e-6) break
    const scale = solveScale(rows, frame, ceiling, best?.scale ?? floor)
    if (scale != null && (!best || scale > best.scale + 1e-6)) best = { rows, scale }
  }
  if (!best) return null
  const { rows, scale } = best
  const tight = placeRows(rows, scale, frame)!
  const centre = (frame.widthMm - tight.widthMm) / 2
  const gap = rows.length > 1
    ? Math.min(MAX_EXTRA_ROW_GAP_MM, (frame.heightMm - tight.heightMm) / (rows.length - 1))
    : 0
  // Spread and centre the boards where that keeps the QR code and info box clear.
  const { placed } =
    placeRows(rows, scale, frame, centre, gap) ?? placeRows(rows, scale, frame, centre) ??
    placeRows(rows, scale, frame, 0, gap) ?? tight
  return {
    scale,
    marginMm,
    infoBlockScale,
    boards: placed.map(({ board, x, top, y }) => ({
      panelLayout: board.input.panelLayout,
      bounds: board.bounds,
      titleXMm: x,
      titleYMm: top,
      xMm: x,
      yMm: y,
    })),
  }
}

/** One A3 sheet with all these boards, or null when their symbols would print below the sheet minimum. */
export function fitEendraadBoardsOnSheet(inputs: readonly SheetBoardInput[]): EendraadSheetLayout | null {
  const boards = inputs.map(measureBoard)
  if (boards.length === 0 || boards.some((board) => board == null)) return null
  const measured = boards as MeasuredBoard[]
  // The same margin rule as every other page: 15 mm unless the symbols would print undersized.
  const usual = fitAtMargin(measured, resolvePageMarginMm({ meetsMinimum: true }), 1)
  if (usual && meetsMinimumSymbolSize(usual.scale)) return usual
  const compact = fitAtMargin(measured, resolvePageMarginMm({ meetsMinimum: false }), DENSE_EENDRAAD_INFO_BLOCK_SCALE)
  if (!compact || (usual && usual.scale >= compact.scale)) return usual
  return compact
}
