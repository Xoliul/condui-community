/**
 * Compact one-wire page packing (export only).
 *
 * A dense board is packed by collision of its painted rectangles with the title, the QR
 * code and the info box. Every page shares one physical top. A vertical circuit note that
 * would run into the title or off the top of the sheet is placed differently on that page
 * when its own circuit has room: sideways just past the title, wrapped into a wider and
 * shorter block, over another column of its circuit, or a combination. Notes that fit
 * stay as they are, so the scene's top follows the highest note actually drawn.
 */

import { getPageDimensions, PAGE_MARGIN, type ExportPaperSize } from '../pageSizes'
import {
  getEendraadInfoBlockObstacleMm,
  getEendraadTopObstaclesMm,
  INFO_BLOCK_GAP_MM,
} from '../pdfPageLayout'
import type { EendraadNotePlacement } from '../types'
import { getNoteTextVariants, getVerticalNoteRect } from './eendraadNoteCandidates'
import type { EendraadPaintModel, NotePaint, PaintRect } from './eendraadPaintRegions'

export type NotePlacement = EendraadNotePlacement

export interface CoreRange {
  left: number
  right: number
}

export interface CompactPlacement {
  /** Physical top of the schematic, shared by every page. */
  top: number
  /** Scene y of the highest painted thing once the notes are placed; the crop's top. */
  topY: number
  /** Placements of changed notes per slice, index-aligned with the slices of the evaluated scale. */
  notePlacements: NotePlacement[][]
}

export interface CompactPackingParams {
  model: EendraadPaintModel
  /** Scene bounds the slices crop horizontally to; the top comes from the placement. */
  bounds: PaintRect
  panelTitle: string
  paperSize: ExportPaperSize
  infoWidth?: number
  infoHeight?: number
  infoScale: number
  /** Page margin of this board's pages; defaults to the usual 15 mm. */
  marginMm?: number
  overlapPxAt: (scale: number) => number
  slicesAt: (scale: number, paper: ExportPaperSize) => CoreRange[]
  /** Page count of the ordinary packing on this paper; compact packing never exceeds it. */
  todayPages: (paper: ExportPaperSize) => number
}

const SHIFT_NOTE_GAP_PX = 2
/**
 * A note's text ends 26 px above its circuit's top row, whose painted piece reaches 30 px
 * above the row's centre; the overlap is by design, so clearance is judged this far up.
 */
const NOTE_PIECE_MARGIN_PX = 5
const EPS_MM = 0.01

function intersects(a: PaintRect, b: PaintRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

const INDEX_CELL_PX = 200

/** Cell index over scene rectangles so a note candidate only meets the rectangles near it. */
function indexRects(rects: PaintRect[]) {
  const cells = new Map<number, PaintRect[]>()
  for (const rect of rects) {
    const first = Math.floor(rect.x / INDEX_CELL_PX)
    const last = Math.floor((rect.x + rect.width) / INDEX_CELL_PX)
    for (let cell = first; cell <= last; cell++) {
      const list = cells.get(cell)
      if (list) list.push(rect)
      else cells.set(cell, [rect])
    }
  }
  return {
    some(area: PaintRect, test: (rect: PaintRect) => boolean): boolean {
      const first = Math.floor(area.x / INDEX_CELL_PX)
      const last = Math.floor((area.x + area.width) / INDEX_CELL_PX)
      for (let cell = first; cell <= last; cell++) {
        if (cells.get(cell)?.some(test)) return true
      }
      return false
    },
  }
}

/**
 * Evaluate one scale: the physical top that clears the info box, with the note
 * placements needed to clear the title, the QR and the top edge, or null when infeasible.
 */
export function evaluateCompactPlacement(
  params: CompactPackingParams,
  scale: number,
  paper: ExportPaperSize,
  maxPages: number,
  /** Filled with the reason when the scale is infeasible (packing debug only). */
  why?: { reason?: string },
): CompactPlacement | null {
  const { model } = params
  const margin = params.marginMm ?? PAGE_MARGIN
  const fail = (reason: string): null => {
    if (why) why.reason = reason
    return null
  }
  const slices = params.slicesAt(scale, paper)
  if (slices.length > maxPages) return fail(`page cap: ${slices.length} pages at this scale, at most ${maxPages}`)
  // A free note is drawn whole on the page holding its anchor, so no page may cut through it.
  for (const note of model.freeNotes ?? []) {
    if (!slices.some((slice) => note.x >= slice.left - 1e-6 && note.x + note.width <= slice.right + 1e-6)) {
      return fail('a free note would be cut by a page edge')
    }
  }
  const page = getPageDimensions('landscape', paper)
  const contentWidth = page.width - margin * 2
  const info = getEendraadInfoBlockObstacleMm('landscape', params.infoWidth, paper, params.infoHeight, params.infoScale, margin)
  const headers = getEendraadTopObstaclesMm(paper, params.panelTitle, margin).filter((header) => header.width > 0)
  const title = headers[0]
  const overlap = params.overlapPxAt(scale)

  const geometry = slices.map((slice) => {
    const renderLeft = slice.left - overlap
    const renderWidth = Math.min(slice.right - slice.left + 2 * overlap, contentWidth / scale)
    const pageX = margin + (contentWidth - renderWidth * scale) / 2
    return { slice, renderLeft, renderWidth, pageX }
  })
  const toPage = (g: (typeof geometry)[number], sceneX: number) => g.pageX + (sceneX - g.renderLeft) * scale
  const toScene = (g: (typeof geometry)[number], pageX: number) => g.renderLeft + (pageX - g.pageX) / scale

  const crossesX = (obstacle: { x: number; width: number }, x: number, endX: number) =>
    x < obstacle.x + obstacle.width + INFO_BLOCK_GAP_MM && endX + INFO_BLOCK_GAP_MM > obstacle.x
  const pageSpan = (g: (typeof geometry)[number], rect: PaintRect): [number, number] | null => {
    const left = Math.max(rect.x, g.slice.left)
    const right = Math.min(rect.x + rect.width, g.slice.right, g.renderLeft + g.renderWidth)
    return right <= left ? null : [toPage(g, left), toPage(g, right)]
  }

  // The bottom of the sheet (and the info box) fixes where every scene y lands on paper:
  // page y = lift + y * scale. How high the scene reaches then follows from the notes.
  let lift = page.height - margin - model.bottom * scale
  const everything = [...model.regions, ...model.notes.map((note) => note.rect)]
  for (const g of geometry) {
    for (const rect of everything) {
      const span = pageSpan(g, rect)
      if (!span || !crossesX(info, span[0], span[1])) continue
      lift = Math.min(lift, info.y - INFO_BLOCK_GAP_MM - (rect.y + rect.height) * scale)
    }
  }
  const pageYOf = (sceneY: number) => lift + sceneY * scale
  if (pageYOf(model.regionsTop) < margin - 1e-9) {
    return fail('top margin: the paint reaches above the page margin (sheet height / info-box chain)')
  }

  const hitsHeader = (header: { x: number; width: number; y: number; height: number }, span: [number, number], rect: PaintRect) =>
    crossesX(header, span[0], span[1]) && pageYOf(rect.y) < header.y + header.height + INFO_BLOCK_GAP_MM - 1e-9
  const clearOfHeaders = (g: (typeof geometry)[number], rect: PaintRect) => {
    const span = pageSpan(g, rect)
    return !!span && !headers.some((header) => hitsHeader(header, span, rect))
  }
  const onSheet = (rect: PaintRect) => pageYOf(rect.y) >= margin - 1e-9

  for (const g of geometry) {
    for (const rect of model.regions) {
      const span = pageSpan(g, rect)
      if (!span) continue
      const hit = headers.findIndex((header) => hitsHeader(header, span, rect))
      if (hit >= 0) return fail(`${hit === 0 ? 'title' : 'QR'}: paint runs into it`)
    }
  }
  const pieceIndex = indexRects(model.pieces)
  const pageNotesOf = (g: (typeof geometry)[number]) => model.notes
    .filter((note) => note.anchorX >= g.slice.left && note.anchorX < g.slice.right)
    .sort((a, b) => b.anchorX - a.anchorX)

  /** Where each note goes when only the notes in `keep` stay as drawn; null when a note has no room. */
  const placeAll = (keep: ReadonlySet<NotePaint>) => {
    const notePlacements: NotePlacement[][] = []
    const noteTops = new Map<NotePaint, number>()
    for (const g of geometry) {
      // Notes of this page, right to left so a neighbour's final position is known.
      const pageNotes = pageNotesOf(g)
      const placed = new Map<NotePaint, PaintRect>()
      const placements: NotePlacement[] = []

      const clearOfOthers = (note: NotePaint, rect: PaintRect, anchorY: number) => {
        const paint = { ...rect, height: Math.max(1, anchorY - NOTE_PIECE_MARGIN_PX - rect.y) }
        if (pieceIndex.some(paint, (piece) => intersects(piece, paint))) return false
        const padded = { ...rect, x: rect.x - SHIFT_NOTE_GAP_PX, width: rect.width + 2 * SHIFT_NOTE_GAP_PX }
        return !model.notes.some((other) => other !== note && intersects(placed.get(other) ?? other.rect, padded))
      }

      /**
       * The collision-free placement with the lowest top (most headroom) over every column
       * of the note's own circuit and every word wrap that fits it. Ties keep the own column,
       * then fewer lines, then no sideways shift past the title. The note as drawn today is
       * a candidate too, so a note nothing improves stays where it is.
       */
      const bestPlacement = (note: NotePaint): { rect: PaintRect; placement: NotePlacement | null } | null => {
        const vertical = note.orientation === 'vertical'
        const variants = vertical
          ? getNoteTextVariants(note.label, note.limitRight - note.limitLeft)
          : [{ text: note.label, lineCount: 0 }]
        const anchors = [
          { x: note.anchorX, y: note.anchorY },
          ...(vertical ? note.columns.map((column) => ({ x: column.anchorX, y: column.anchorY })) : []),
        ]
        const reach = Math.min(note.limitRight, g.slice.right - SHIFT_NOTE_GAP_PX)
        let best: { rect: PaintRect; placement: NotePlacement | null } | null = null
        const consider = (rect: PaintRect, placement: NotePlacement | null) => {
          // Candidates arrive in tie-break order, so only a clearly lower top replaces the best.
          if (!best || rect.y > best.rect.y + 0.5) best = { rect, placement }
        }
        for (const [anchorIndex, anchor] of anchors.entries()) {
          for (const [variantIndex, variant] of variants.entries()) {
            const base = vertical ? getVerticalNoteRect(variant.text, anchor.x, anchor.y) : note.rect
            const isOriginal = anchorIndex === 0 && variantIndex === 0
            if (isOriginal) {
              if (onSheet(note.rect) && clearOfHeaders(g, note.rect)) consider(note.rect, null)
            }
            for (const sideways of [false, true]) {
              let dx = 0
              if (sideways) {
                if (!title) break
                dx = toScene(g, title.x + title.width + INFO_BLOCK_GAP_MM + EPS_MM) - base.x
                if (dx <= 0) continue
              } else if (isOriginal) {
                continue
              }
              const rect = { ...base, x: base.x + dx }
              if (rect.x < Math.max(note.limitLeft, g.slice.left) || rect.x + rect.width > reach) continue
              if (!onSheet(rect) || !clearOfHeaders(g, rect)) continue
              if (!clearOfOthers(note, rect, anchor.y)) continue
              consider(rect, { circuitId: note.circuitId, x: anchor.x + dx, y: anchor.y, text: variant.text })
              // The shifted copy only matters when the unshifted one collides.
              break
            }
          }
        }
        return best
      }

      for (const note of pageNotes) {
        if (!pageSpan(g, note.rect)) continue
        const found = keep.has(note) ? { rect: note.rect, placement: null } : bestPlacement(note)
        if (!found) return fail('a note has no collision-free place')
        placed.set(note, found.rect)
        if (found.placement) placements.push(found.placement)
      }
      for (const [note, rect] of placed) noteTops.set(note, rect.y)
      notePlacements.push(placements)
    }
    return { notePlacements, noteTops }
  }

  // A note stays as drawn when it does not reach above the board's top, which is set by
  // everything else: the non-note paint and the other notes' final places. Only the notes
  // that would stick out above it are searched. Keepers only ever join, so this ends.
  const keep = new Set<NotePaint>()
  const drawnFits = (note: NotePaint) => {
    const g = geometry.find((candidate) => note.anchorX >= candidate.slice.left && note.anchorX < candidate.slice.right)
    return !!g && !!pageSpan(g, note.rect) && onSheet(note.rect) && clearOfHeaders(g, note.rect)
  }
  for (const note of model.notes) if (note.rect.y >= model.regionsTop - 0.5 && drawnFits(note)) keep.add(note)
  let result = placeAll(keep)
  for (let round = 0; result && round <= model.notes.length; round++) {
    const boardTop = Math.min(model.regionsTop, ...model.notes.map((note) => result!.noteTops.get(note) ?? note.rect.y))
    const joining = model.notes.filter((note) => !keep.has(note) && note.rect.y >= boardTop - 0.5 && drawnFits(note))
    if (joining.length === 0) break
    for (const note of joining) keep.add(note)
    result = placeAll(keep)
  }
  if (!result) return fail('a note has no collision-free place')
  const { notePlacements, noteTops } = result

  const topY = Math.min(model.regionsTop, ...model.notes.map((note) => noteTops.get(note) ?? note.rect.y))
  const top = pageYOf(topY)
  if (top < margin - 1e-9) return fail('top margin: the highest note reaches above the page margin')
  return { top, topY, notePlacements }
}

export interface CompactSolution extends CompactPlacement {
  scale: number
  /** Smallest scale above the solution that was infeasible; the upper bound when none was. */
  rejectedScale: number
  /** Largest scale the search was allowed to try. */
  upperScale: number
  /** Page count the solution was allowed (today's, or more when that was needed to reach the minimum). */
  maxPages: number
  /** Why `upperScale` is the upper bound: the page height / maximum scale, or the minimum symbol size. */
  upperReason: 'height fit' | 'minimum reached'
  /** True when pages beyond today's count were granted. */
  extraPages: boolean
}

/**
 * Largest scale up to `upper` that stays within `maxPages` and clears every obstacle.
 * Page cuts and ownership change with scale, so a feasible interval is found first.
 */
export function solveCompactPacking(
  params: CompactPackingParams,
  normalScale: number,
  upper: number,
  maxPages: number,
  extraPages = false,
): CompactSolution | null {
  const at = (scale: number) => evaluateCompactPlacement(params, scale, 'A4', maxPages)
  let scale = normalScale
  let placement = at(scale)
  let rejected = upper
  for (let step = 0; step <= 64; step++) {
    const candidate = upper - ((upper - normalScale) * step) / 64
    const candidatePlacement = at(candidate)
    if (candidatePlacement) {
      scale = candidate
      placement = candidatePlacement
      break
    }
    rejected = candidate
  }
  if (!placement) return null
  for (let step = 0; step < 20 && rejected > scale; step++) {
    const candidate = (scale + rejected) / 2
    const candidatePlacement = at(candidate)
    if (!candidatePlacement) rejected = candidate
    else {
      scale = candidate
      placement = candidatePlacement
    }
  }
  if (params.paperSize !== 'A4') {
    const paperPlacement = evaluateCompactPlacement(
      params,
      scale,
      params.paperSize,
      // A3 reuses A4's physical scale; extra A4 pages never force more A3 pages than that scale needs.
      extraPages
        ? Math.max(params.todayPages(params.paperSize), params.slicesAt(scale, params.paperSize).length)
        : params.todayPages(params.paperSize),
    )
    if (!paperPlacement) return null
    placement = paperPlacement
  }
  return {
    scale, rejectedScale: rejected, upperScale: upper, maxPages, upperReason: 'height fit', extraPages, ...placement,
  }
}

/** Tolerance within which a smaller page count counts as reaching the best scale. */
const FEWEST_PAGES_TOLERANCE = 0.99
/** Most pages a board may gain beyond today's count to reach the minimum symbol size. */
const MAX_EXTRA_PAGES = 6

/**
 * Today's page count stays while the board meets the minimum symbol size within it. Below the
 * minimum, pages are added only while that enlarges the symbols (never past `minScale`), and the
 * fewest pages that reach the best scale (within 1%) are used.
 */
export function solveCompactPackingForMinimum(
  params: CompactPackingParams,
  normalScale: number,
  upper: number,
  todayPages: number,
  minScale: number,
  meetsMinimum: (scale: number) => boolean,
): CompactSolution | null {
  const base = solveCompactPacking(params, normalScale, upper, todayPages)
  if (base && meetsMinimum(base.scale)) return base
  const cap = Math.min(upper, minScale)
  const baseScale = base?.scale ?? normalScale
  if (cap <= baseScale) return base
  const mark = (solution: CompactSolution): CompactSolution =>
    cap < upper && solution.scale >= cap - 1e-9 ? { ...solution, upperReason: 'minimum reached' } : solution
  const best = solveCompactPacking(params, normalScale, cap, todayPages + MAX_EXTRA_PAGES, true)
  if (!best || best.scale <= baseScale * 1.01) return base
  for (let pages = todayPages + 1; pages < todayPages + MAX_EXTRA_PAGES; pages++) {
    const solution = solveCompactPacking(params, normalScale, cap, pages, true)
    if (solution && solution.scale >= best.scale * FEWEST_PAGES_TOLERANCE && solution.scale > baseScale * 1.01) {
      return mark(solution)
    }
  }
  return mark(best)
}
