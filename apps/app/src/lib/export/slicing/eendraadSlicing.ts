/**
 * Eendraad slicing with clean cuts and fixed scale
 *
 * - Page units are the same x/width rectangles drawn by the trunk debug overlay.
 * - Internal seams clip on those exact left/right edges. Nested child envelopes are
 *   used only when a parent is wider than one slice.
 * - Scale and page crop come from the packed trunk/supply paint, not the empty
 *   panel frame or canvas info block, so a short board can fill A4. Each panel
 *   height-fits independently; every page of that panel shares the same scale.
 * - The first page still starts at the packed bus/box left and the last page
 *   still ends at the packed right, so the main bus is not cropped at the ends.
 * - Adjacent pages render a small overlap and clip back to that core seam.
 */

import type { BottomUpPanelLayout, BottomUpCircuitLayout } from '@/lib/layout/bottomUpLayout'
import type { EendraadPackingDebug, ExportScene } from '../types'
import { ExportError } from '../types'
import { exportLog } from '../exportLogger'
import {
  getEendraadSchematicAreaMm,
  getEendraadInfoBlockObstacleMm,
  getEendraadSchematicTopMm,
  limitEendraadScaleToInfoBlockCollision,
  DENSE_EENDRAAD_INFO_BLOCK_SCALE,
  INFO_BLOCK_GAP_MM,
} from '../pdfPageLayout'
import { getPageDimensions, PAGE_MARGIN, resolvePageMarginMm, type ExportPaperSize } from '../pageSizes'
import { isHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'
import { getHorizontalDomoticaPageCutPoints } from '@/lib/layout/horizontalDomoticaOutputLabels'
import { getCircuitBusSectionId } from '@/lib/panel/panelBusSections'
import { getPanelPackedPaintBounds } from '@/lib/layout/trunkPaintedEnvelope'
import { buildEendraadPaintModel, getSupplyPaintRects, type EendraadPaintModel } from './eendraadPaintRegions'
import { collectSceneInk, type SceneInk } from './eendraadSceneInk'
import { solveCompactPackingForMinimum, type CompactPackingParams, type CompactSolution, type NotePlacement } from './eendraadCompactPacking'
import { resolveFeedLabelWrap, type FeedLabelWrap } from './eendraadFeedLabel'
import {
  extendBoundsToFreeNotes,
  getFreeNoteCutBans,
  isCutBanned,
  moveCutOutOfBans,
  selectBoardFreeNotes,
} from './eendraadFreeNotes'
import type { PaintRect } from './eendraadPaintRegions'

/** Overlap between adjacent slices in scene pixels is derived from this physical margin. */
const SLICE_OVERLAP_MM = 2
/** Compact pages keep both overlaps inside the sheet width so no painted edge is cropped. */
const COMPACT_OVERLAP_RESERVE_MM = 2 * SLICE_OVERLAP_MM

/**
 * Maximum scale (mm per scene pixel) for eendraad export. The height-based scale is capped
 * so the diagram does not appear larger than this; taller diagrams scale down to fit and
 * slicing adjusts (fewer, wider slices). This is the shared one-wire scale ceiling: keep
 * it high enough to fill A4 around the title, QR, and info block after packing
 * to the painted trunks. Height-fit of those trunks is the usual limiter, and
 * the result is then collided against the PDF info-box obstacle.
 */
export const EENDRAAD_MAX_SCALE_MM_PER_PX = 0.36

/**
 * Smallest printed size of a one-wire symbol's artwork (about 20 px of the 30 px cell).
 * The export dialog warns, and changes nothing, when a board prints below it. The plan
 * equivalent is SITPLAN_MIN_SYMBOL_MM in sitplanSheets/planSitplanSheets.ts.
 */
export const EENDRAAD_MIN_SYMBOL_MM = 5
export const EENDRAAD_SYMBOL_ARTWORK_PX = 20
export const EENDRAAD_MIN_SCALE_MM_PER_PX = EENDRAAD_MIN_SYMBOL_MM / EENDRAAD_SYMBOL_ARTWORK_PX

export interface FrameSlice {
  x: number
  y: number
  width: number
  height: number
  circuitIds: string[]
  /** Overlap in scene px (each side); used to expand render bounds and clip to content. */
  overlapPx?: number
  /** Page margin of this page; 15 mm unless the board would print undersized (then 8 mm). */
  pageMarginMm?: number
  /** Export-only physical top position, shared by all pages of a compact board. */
  schematicTopMm?: number
  /** Share of the usual info-box size on a dense board; every page draws this size. */
  infoBlockScale?: number
  /** Circuit notes placed differently on this page only (moved, wrapped), to clear the title or the top edge. */
  notePlacements?: NotePlacement[]
  /** The supply feed label on two lines; set on every page of the board. */
  feedLabelLines?: [string, string]
}

export interface EendraadSlicingResult {
  slices: FrameSlice[]
  globalScale: number
  mainBusY: number
  /** What compact packing worked from, for the dev packing-debug overlay. */
  packingTrace?: PackingTrace
  /** Dev only, per slice; set by the export pipeline when packing debug is on. */
  packingDebug?: EendraadPackingDebug[]
}

/** One top-level painted trunk envelope and its nested circuit ownership. */
interface MainBusBlock {
  left: number
  right: number
  circuitIds: string[]
  busSectionId: string
  /** Child circuit extents used for safe internal cut points when the block is oversized. */
  nestedExtents?: Array<{ left: number; right: number }>
  /** Cut points between the outputs of a horizontal domotica module, used when the block is oversized. */
  internalCutPoints?: number[]
}

function getCircuitEnvelope(circuitLayout: BottomUpCircuitLayout): { left: number; right: number } {
  return { left: circuitLayout.x, right: circuitLayout.x + circuitLayout.width }
}

function addEnvelopeSeam(points: number[], left: { right: number }): void {
  points.push(left.right)
}

/** Cut points between the outputs of every horizontal domotica module of one circuit. */
function getHorizontalModuleCutPoints(
  panelLayout: BottomUpPanelLayout,
  circuitLayout: BottomUpCircuitLayout
): number[] {
  const endpoints = circuitLayout.circuit.endpoints ?? []
  return endpoints.flatMap((endpoint) => {
    if (!isHorizontalDomotica(endpoint)) return []
    const element = panelLayout.elements.find(
      (candidate) => candidate.type === 'endpoint' && candidate.endpointId === endpoint.id
    )
    if (!element) return []
    return getHorizontalDomoticaPageCutPoints(endpoint, endpoints, element.position, circuitLayout.circuit.code)
  })
}

/**
 * Build safe page units from the same x/width rectangles drawn by the trunk debug overlay.
 * A top-level envelope owns every nested descendant. An inconsistent/legacy layout where a
 * descendant protrudes beyond its parent is conservatively unioned into the parent block.
 */
function getMainBusBlocks(panelLayout: BottomUpPanelLayout): MainBusBlock[] {
  const circuits = panelLayout.circuits
  const blocks: MainBusBlock[] = []
  const childrenByParentId = new Map<string, BottomUpCircuitLayout[]>()
  for (const circuit of circuits) {
    const parentId = circuit.parentCircuit?.id
    if (!parentId) continue
    const children = childrenByParentId.get(parentId) ?? []
    children.push(circuit)
    childrenByParentId.set(parentId, children)
  }

  const collectDescendants = (root: BottomUpCircuitLayout): BottomUpCircuitLayout[] => {
    const descendants: BottomUpCircuitLayout[] = []
    const visit = (parentId: string) => {
      for (const child of childrenByParentId.get(parentId) ?? []) {
        descendants.push(child)
        visit(child.circuit.id)
      }
    }
    visit(root.circuit.id)
    return descendants
  }

  const topLevel = circuits.filter((cl) => cl.parentCircuit === null).sort((a, b) => a.x - b.x)

  for (const cl of topLevel) {
    const descendants = collectDescendants(cl)
    const ownedLayouts = [cl, ...descendants]
    const ownedExtents = ownedLayouts.map(getCircuitEnvelope)
    const left = Math.min(...ownedExtents.map((extent) => extent.left))
    const right = Math.max(...ownedExtents.map((extent) => extent.right))
    const directChildren = childrenByParentId.get(cl.circuit.id) ?? []
    const internalCutPoints = ownedLayouts.flatMap((layout) => getHorizontalModuleCutPoints(panelLayout, layout))
    blocks.push({
      left,
      right,
      circuitIds: ownedLayouts.map((layout) => layout.circuit.id),
      busSectionId: getCircuitBusSectionId(
        panelLayout.panel,
        cl.circuit,
        cl.parentRcd ?? cl.protection ?? undefined
      ),
      nestedExtents: directChildren.map(getCircuitEnvelope).sort((a, b) => a.left - b.left),
      ...(internalCutPoints.length > 0 ? { internalCutPoints } : {}),
    })
  }

  return blocks.sort((a, b) => a.left - b.left)
}

type CutBans = ReadonlyArray<{ left: number; right: number }>

/**
 * Cut points: scene left, the right edge of each finished envelope, and scene right.
 * For oversized RCD or parent/sub-circuit blocks, add nested child right edges between
 * adjacent circuits. Outer scene bounds stay available so the first and last pages
 * can keep the bus bar ends.
 */
function getCutPoints(
  blocks: MainBusBlock[],
  sceneBounds: ExportScene['bounds'],
  sliceWidthPx: number,
  cutBans: CutBans = [],
): number[] {
  const points: number[] = [sceneBounds.x]
  const sceneRight = sceneBounds.x + sceneBounds.width

  for (let i = 0; i < blocks.length - 1; i++) {
    addEnvelopeSeam(points, blocks[i]!)
  }
  for (const block of blocks) {
    if (!block.nestedExtents || block.nestedExtents.length < 2) continue
    if (block.right - block.left <= sliceWidthPx) continue
    for (let j = 0; j < block.nestedExtents.length - 1; j++) {
      addEnvelopeSeam(points, block.nestedExtents[j]!)
    }
  }
  for (const block of blocks) {
    if (!block.internalCutPoints || block.right - block.left <= sliceWidthPx) continue
    points.push(...block.internalCutPoints)
  }
  points.push(sceneRight)
  // No cut may fall inside a free note (its text must stay whole on one page).
  const isEnd = (point: number) => point === sceneBounds.x || point === sceneRight
  return [...new Set(points)].filter((point) => isEnd(point) || !isCutBanned(point, cutBans)).sort((a, b) => a - b)
}

function isBusSectionBoundary(blocks: MainBusBlock[], cutPoint: number): boolean {
  for (let index = 0; index < blocks.length - 1; index++) {
    const left = blocks[index]!
    const right = blocks[index + 1]!
    if (left.busSectionId === right.busSectionId) continue
    if (Math.abs(left.right - cutPoint) < 0.01) return true
  }
  return false
}

/** Pack bounds grown to hold the free notes the board draws, with those notes. */
export function getBoardPackBounds(
  panelLayout: BottomUpPanelLayout,
  sceneBounds: ExportScene['bounds'],
  allFreeNotes: readonly PaintRect[],
): { packBounds: ExportScene['bounds']; freeNotes: PaintRect[] } {
  const packBounds = getPackBounds(panelLayout, sceneBounds)
  if (allFreeNotes.length === 0) return { packBounds, freeNotes: [] }
  const freeNotes = selectBoardFreeNotes(allFreeNotes, packBounds)
  return { packBounds: extendBoundsToFreeNotes(packBounds, freeNotes), freeNotes }
}

function getPackBounds(
  panelLayout: BottomUpPanelLayout,
  sceneBounds: ExportScene['bounds']
): ExportScene['bounds'] {
  const packed = getPanelPackedPaintBounds(panelLayout)
  if (!packed) return sceneBounds
  return {
    x: packed.x,
    y: packed.y,
    width: packed.width,
    height: packed.height,
    space: 'scene',
  }
}

/**
 * Height-fit one panel into the A4 schematic area, capped at the readable
 * maximum and collided against the info-box obstacle. All pages of this panel
 * use the same value; other panels may differ.
 */
export function chooseEendraadPanelScale(
  packHeightPx: number,
  paperSize: ExportPaperSize = 'A4',
  infoBlockNativeWidth?: number,
  infoBlockNativeHeight?: number,
  marginMm = PAGE_MARGIN
): number {
  // A3 keeps the A4 physical scale so the wider sheet carries more circuits per
  // page instead of enlarging the same content. The A3 sheet is larger in both
  // directions, so the A4 scale always clears its (smaller) info box.
  const heightMm = getEendraadSchematicAreaMm('landscape', 'A4', marginMm).heightMm
  const heightFit = Math.min(EENDRAAD_MAX_SCALE_MM_PER_PX, heightMm / Math.max(packHeightPx, 1))
  const a4Scale = limitEendraadScaleToInfoBlockCollision(
    packHeightPx,
    heightFit,
    infoBlockNativeWidth,
    'A4', undefined, infoBlockNativeHeight, 1, marginMm
  )
  if (paperSize === 'A4') return a4Scale
  return limitEendraadScaleToInfoBlockCollision(
    packHeightPx,
    a4Scale,
    infoBlockNativeWidth,
    paperSize, undefined, infoBlockNativeHeight, 1, marginMm
  )
}

/** Native width of the panel's laid-out info block (optional columns widen it). */
function getPanelInfoBlockNativeWidth(panelLayout: BottomUpPanelLayout): number | undefined {
  return panelLayout.layoutBlocks?.find((block) => block.kind === 'info-block')?.width
}

interface CoreSlice {
  left: number
  right: number
}

/**
 * Page width in scene px. `reserveMm` keeps room for the render overlap on both sides
 * (compact packing fills pages to the edge, so the overlap would otherwise clip content).
 */
function getSliceWidthPxForScale(scale: number, paperSize: ExportPaperSize = 'A4', reserveMm = 0, marginMm = PAGE_MARGIN): number {
  return (getEendraadSchematicAreaMm('landscape', paperSize, marginMm).widthMm - reserveMm) / scale
}

function getSliceOverlapPx(globalScale: number): number {
  return SLICE_OVERLAP_MM / globalScale
}

function getBlocksInRange(blocks: MainBusBlock[], left: number, right: number): MainBusBlock[] {
  return blocks.filter((block) => block.left < right && block.right > left)
}

function buildCoreSlices(
  blocks: MainBusBlock[],
  sceneBounds: ExportScene['bounds'],
  globalScale: number,
  paperSize: ExportPaperSize = 'A4',
  reserveMm = 0,
  marginMm = PAGE_MARGIN,
  cutBans: CutBans = [],
): CoreSlice[] {
  const sliceWidthPx = getSliceWidthPxForScale(globalScale, paperSize, reserveMm, marginMm)
  const cutPoints = getCutPoints(blocks, sceneBounds, sliceWidthPx, cutBans)
  const sceneRight = sceneBounds.x + sceneBounds.width
  const slices: CoreSlice[] = []
  let startX = sceneBounds.x

  while (startX < sceneRight - 1) {
    const maxEndX = startX + sliceWidthPx
    const candidates = cutPoints.filter((cutPoint) => cutPoint > startX && cutPoint <= maxEndX)
    const furthestEndX = candidates.at(-1) ?? startX
    let bestEndX = furthestEndX

    // A physical bus-section transition is the cleanest place to break a drawing. Prefer
    // the latest such boundary that makes a useful page, but never isolate the first block
    // merely to preserve a section boundary. This keeps e.g. 1 grid + many backup circuits
    // packed naturally while making balanced grid/backup runs land on separate pages.
    const preferredBoundary = candidates
      .filter((cutPoint) => isBusSectionBoundary(blocks, cutPoint))
      .filter((cutPoint) => {
        const pageBlocks = getBlocksInRange(blocks, startX, cutPoint)
        const utilization = (cutPoint - startX) / sliceWidthPx
        return pageBlocks.length >= 2 && utilization >= 0.45
      })
      .at(-1)
    if (preferredBoundary != null) {
      const pagesAfterPreferred = Math.ceil((sceneRight - preferredBoundary) / sliceWidthPx)
      const pagesAfterFurthest = Math.ceil((sceneRight - furthestEndX) / sliceWidthPx)
      if (pagesAfterPreferred <= pagesAfterFurthest) bestEndX = preferredBoundary
    }
    if (bestEndX <= startX) {
      bestEndX = Math.min(startX + sliceWidthPx, sceneRight)
      // A page filled to its width must not end inside a free note either.
      if (bestEndX < sceneRight) bestEndX = moveCutOutOfBans(bestEndX, startX, cutBans)
    }
    // A gap between envelopes can be wider than one page. Never emit a blank
    // page for that gap; jump to the next trunk box instead.
    if (getBlocksInRange(blocks, startX, bestEndX).length === 0) {
      const nextBlock = blocks.find((block) => block.left >= startX)
      if (nextBlock && nextBlock.left < sceneRight) {
        startX = nextBlock.left
        continue
      }
      if (slices.length > 0) {
        slices[slices.length - 1]!.right = sceneRight
      }
      break
    }
    slices.push({ left: startX, right: bestEndX })
    startX = bestEndX
  }

  // Greedy packing can put every available block on the penultimate page and
  // leave one circuit alone. A single block can also contain a complete
  // differential rail with several circuits; keep that group on its own page.
  // For a lone circuit, move the smallest possible safe block group to
  // the tail when both resulting pages still fit and contain at least two
  // independent main-bus blocks. This changes only page cuts, never layout.
  if (slices.length >= 2) {
    const previous = slices[slices.length - 2]!
    const tail = slices[slices.length - 1]!
    const previousBlocks = getBlocksInRange(blocks, previous.left, previous.right)
    const tailBlocks = getBlocksInRange(blocks, tail.left, tail.right)

    if (
      tailBlocks.length === 1 &&
      tailBlocks[0]!.circuitIds.length === 1 &&
      previousBlocks.length >= 3
    ) {
      const candidates = cutPoints
        .filter((cutPoint) => cutPoint > previous.left && cutPoint < previous.right)
        .sort((a, b) => b - a)
      for (const cutPoint of candidates) {
        const leftBlocks = getBlocksInRange(blocks, previous.left, cutPoint)
        const rightBlocks = getBlocksInRange(blocks, cutPoint, tail.right)
        if (
          cutPoint - previous.left <= sliceWidthPx &&
          tail.right - cutPoint <= sliceWidthPx &&
          leftBlocks.length >= 2 &&
          rightBlocks.length >= 2
        ) {
          previous.right = cutPoint
          tail.left = cutPoint
          break
        }
      }
    }
  }

  return slices
}

function getSlicingMetrics(
  panelLayout: BottomUpPanelLayout,
  scene: ExportScene,
  globalScale: number,
  paperSize: ExportPaperSize = 'A4',
  marginMm = PAGE_MARGIN,
  allFreeNotes: readonly PaintRect[] = [],
): { pageCount: number; sparseTail: boolean } {
  const blocks = getMainBusBlocks(panelLayout)
  if (blocks.length === 0) return { pageCount: 1, sparseTail: false }
  const board = getBoardPackBounds(panelLayout, scene.bounds, allFreeNotes)
  const slices = buildCoreSlices(
    blocks,
    board.packBounds,
    globalScale,
    paperSize,
    0,
    marginMm,
    getFreeNoteCutBans(board.freeNotes)
  )
  const tail = slices.at(-1)
  return {
    pageCount: slices.length,
    sparseTail:
      slices.length > 1 && !!tail && getBlocksInRange(blocks, tail.left, tail.right).length <= 2,
  }
}

interface EendraadPacking {
  scale: number
  /** Page margin every page of this board is laid out with (15 mm, or 8 mm when the symbols would print undersized). */
  marginMm: number
  schematicTopMm?: number
  /** Dense boards draw a smaller info box; every page draws exactly what packing assumed. */
  infoBlockScale?: number
  /** Tight scene bounds every page of a compactly packed board crops to. */
  bounds?: ExportScene['bounds']
  notePlacements?: NotePlacement[][]
  feedLabelLines?: [string, string]
  /** What the compact packing worked from; read only by the dev packing-debug overlay. */
  trace?: PackingTrace
}

export interface PackingTrace {
  model: EendraadPaintModel
  params: CompactPackingParams
  solution: CompactSolution
  wrap: FeedLabelWrap | null
  normalScale: number
}

/** Try a tighter sheet only when text is unusually small and every page clears the chrome. */
function chooseEendraadPacking(
  panelLayout: BottomUpPanelLayout,
  packBounds: ExportScene['bounds'],
  paperSize: ExportPaperSize,
  panelTitle?: string,
  /** Real ink of the rendered scene; without it the layout's own extents stand in for it. */
  ink: SceneInk | null = null,
  /** Free notes this board draws (already inside `packBounds`). */
  freeNotes: readonly PaintRect[] = [],
): EendraadPacking {
  // One decision per board: the usual margin while the symbols meet the minimum printed
  // size there, otherwise the compact margin when that makes them larger.
  const usual = choosePackingAtMargin(panelLayout, packBounds, paperSize, panelTitle, ink, resolvePageMarginMm({ meetsMinimum: true }), freeNotes)
  if (meetsMinimumSymbolSize(usual.scale)) return usual
  const compact = choosePackingAtMargin(panelLayout, packBounds, paperSize, panelTitle, ink, resolvePageMarginMm({ meetsMinimum: false }), freeNotes)
  return compact.scale > usual.scale ? compact : usual
}

/** The symbol check shared by the margin decision and the dialog warning (rounded to the shown tenth). */
export function meetsMinimumSymbolSize(scale: number): boolean {
  return Math.round(scale * EENDRAAD_SYMBOL_ARTWORK_PX * 10) / 10 >= EENDRAAD_MIN_SYMBOL_MM
}

function choosePackingAtMargin(
  panelLayout: BottomUpPanelLayout,
  packBounds: ExportScene['bounds'],
  paperSize: ExportPaperSize,
  panelTitle: string | undefined,
  ink: SceneInk | null,
  marginMm: number,
  freeNotes: readonly PaintRect[],
): EendraadPacking {
  const infoHeight = panelLayout.layoutBlocks?.find((block) => block.kind === 'info-block')?.height
  const infoWidth = getPanelInfoBlockNativeWidth(panelLayout)
  const normalScale = chooseEendraadPanelScale(packBounds.height, paperSize, infoWidth, infoHeight, marginMm)
  // A board that already prints its symbols at the minimum size keeps the ordinary packing
  // exactly. Every other board goes to the compact solver, which only ever returns a scale
  // at least as large as the ordinary one (it searches from `normalScale` upwards).
  if (meetsMinimumSymbolSize(normalScale)) return { scale: normalScale, marginMm }
  // Without a title reserve, keep the ordinary conservative placement.
  if (panelTitle == null) return { scale: normalScale, marginMm }

  // Pack against what is painted: each circuit's own trunk, the supply pieces, thin bus
  // lines and every note as its own rectangle. A complicated corner simply retains its
  // ordinary layout (the search below fails and the normal scale is kept).
  const plainModel = buildEendraadPaintModel(panelLayout, null, ink, freeNotes)
  if (!Number.isFinite(plainModel.top) || !Number.isFinite(plainModel.bottom) || plainModel.bottom <= plainModel.top) {
    return { scale: normalScale, marginMm }
  }
  const blocks = getMainBusBlocks(panelLayout)
  const cutBans = getFreeNoteCutBans(freeNotes)
  const feedWrap = resolveFeedLabelWrap(panelLayout)
  const solveFor = (wrap: FeedLabelWrap | null) => {
    const model = wrap ? buildEendraadPaintModel(panelLayout, wrap, ink, freeNotes) : plainModel
    // The feed label is the leftmost thing on a board whose supply sits at its left edge.
    const saved = wrap && packBounds.x <= wrap.assemblyLeft + 1 ? wrap.savedLeftPx : 0
    const bounds: ExportScene['bounds'] = {
      x: packBounds.x + saved,
      y: model.top,
      width: packBounds.width - saved,
      height: model.bottom - model.top,
      space: 'scene',
    }
    return { model, bounds, solution: solveCompact(model, bounds) }
  }
  const paramsOf = new Map<typeof plainModel, CompactPackingParams>()
  const solveCompact = (model: typeof plainModel, bounds: ExportScene['bounds']): CompactSolution | null => {
    const slicesAt = (scale: number, paper: ExportPaperSize) => blocks.length
      ? buildCoreSlices(blocks, bounds, scale, paper, COMPACT_OVERLAP_RESERVE_MM, marginMm, cutBans)
      : [{ left: bounds.x, right: bounds.x + bounds.width }]

    // Preserve A4's physical scale on A3. Maximise symbol size without creating
    // another page solely to use the space beside the info box. Today's count is that of the
    // board with its feed label on one line, however narrow two lines make it.
    const todayPages = (paper: ExportPaperSize) => Math.max(1, blocks.length
      ? buildCoreSlices(blocks, packBounds, normalScale, paper, 0, marginMm, cutBans).length
      : 1)
    const maxPages = todayPages('A4')
    // Notes may be placed lower than the highest one drawn today, so only the rest limits the height.
    const upper = Math.min(EENDRAAD_MAX_SCALE_MM_PER_PX,
      (getPageDimensions('landscape', 'A4').height - marginMm * 2) / (model.bottom - model.regionsTop))
    const params: CompactPackingParams = {
        model,
        bounds,
        panelTitle,
        paperSize,
        infoWidth,
        infoHeight,
        infoScale: DENSE_EENDRAAD_INFO_BLOCK_SCALE,
        marginMm,
        overlapPxAt: getSliceOverlapPx,
        slicesAt,
        todayPages,
    }
    paramsOf.set(model, params)
    return solveCompactPackingForMinimum(
      params, normalScale, upper, maxPages, EENDRAAD_MIN_SYMBOL_MM / EENDRAAD_SYMBOL_ARTWORK_PX, meetsMinimumSymbolSize)
  }

  // The feed label goes on two lines whenever it is the leftmost painted thing.
  const wrapped = feedWrap ? solveFor(feedWrap) : null
  const useWrap = !!wrapped?.solution
  const chosen = useWrap ? wrapped! : solveFor(null)
  const solution = chosen.solution
  if (!solution) return { scale: normalScale, marginMm }
  return {
    scale: solution.scale,
    marginMm,
    schematicTopMm: solution.top,
    infoBlockScale: DENSE_EENDRAAD_INFO_BLOCK_SCALE,
    bounds: {
      ...chosen.bounds,
      y: solution.topY,
      height: chosen.model.bottom - solution.topY,
    },
    notePlacements: solution.notePlacements,
    ...(useWrap ? { feedLabelLines: feedWrap!.lines } : {}),
    trace: { model: chosen.model, params: paramsOf.get(chosen.model)!, solution, wrap: useWrap ? feedWrap : null, normalScale },
  }
}

/**
 * A detached supply frame is one page: its painted pieces (the same rectangles an
 * in-board supply contributes) collide with the info box, not the whole frame.
 */
export function placeSupplyFrame(
  panelLayout: BottomUpPanelLayout,
  frameBounds: ExportScene['bounds'],
  paperSize: ExportPaperSize,
  feedWrap: FeedLabelWrap | null,
): { scale: number; schematicTopMm: number; bounds: ExportScene['bounds']; pageMarginMm: number } {
  const usual = placeSupplyFrameAtMargin(panelLayout, frameBounds, paperSize, feedWrap, resolvePageMarginMm({ meetsMinimum: true }))
  if (meetsMinimumSymbolSize(usual.scale)) return usual
  const compact = placeSupplyFrameAtMargin(panelLayout, frameBounds, paperSize, feedWrap, resolvePageMarginMm({ meetsMinimum: false }))
  return compact.scale > usual.scale ? compact : usual
}

function placeSupplyFrameAtMargin(
  panelLayout: BottomUpPanelLayout,
  frameBounds: ExportScene['bounds'],
  paperSize: ExportPaperSize,
  feedWrap: FeedLabelWrap | null,
  marginMm: number,
): { scale: number; schematicTopMm: number; bounds: ExportScene['bounds']; pageMarginMm: number } {
  // The feed label is the leftmost thing when the supply sits at the frame's left edge.
  const saved = feedWrap && frameBounds.x <= feedWrap.assemblyLeft + 1 ? feedWrap.savedLeftPx : 0
  const sceneBounds = { ...frameBounds, x: frameBounds.x + saved, width: frameBounds.width - saved }
  const area = getEendraadSchematicAreaMm('landscape', paperSize, marginMm)
  const topMm = getEendraadSchematicTopMm(paperSize, marginMm)
  const infoHeight = panelLayout.layoutBlocks?.find((block) => block.kind === 'info-block')?.height
  const info = getEendraadInfoBlockObstacleMm(
    'landscape', getPanelInfoBlockNativeWidth(panelLayout), paperSize, infoHeight, 1, marginMm)
  const painted = getSupplyPaintRects(panelLayout, feedWrap)
  const rects = painted.length > 0 ? painted : [sceneBounds]
  let scale = Math.min(
    EENDRAAD_MAX_SCALE_MM_PER_PX,
    area.widthMm / sceneBounds.width,
    area.heightMm / sceneBounds.height
  )
  const colliding = (s: number) => {
    const viewWidth = Math.min(sceneBounds.width, area.widthMm / s)
    const pageX = marginMm + (area.widthMm - viewWidth * s) / 2
    return rects.filter((rect) => {
      const left = Math.max(rect.x, sceneBounds.x)
      const right = Math.min(rect.x + rect.width, sceneBounds.x + viewWidth)
      if (right <= left) return false
      const x = pageX + (left - sceneBounds.x) * s
      const endX = pageX + (right - sceneBounds.x) * s
      return x < info.x + info.width + INFO_BLOCK_GAP_MM && endX + INFO_BLOCK_GAP_MM > info.x
    })
  }
  for (let step = 0; step < 30; step++) {
    let next = scale
    for (const rect of colliding(scale)) {
      next = Math.min(next, (info.y - INFO_BLOCK_GAP_MM - topMm) / (rect.y + rect.height - sceneBounds.y))
    }
    if (next >= scale - 1e-9) break
    scale = Math.max(0.01, next)
  }
  // Centre a short supply in the sheet, but never let a painted piece slide into the info box.
  const slack = colliding(scale).reduce(
    (least, rect) =>
      Math.min(least, info.y - INFO_BLOCK_GAP_MM - topMm - (rect.y + rect.height - sceneBounds.y) * scale),
    Number.POSITIVE_INFINITY
  )
  const centre = Math.max(0, (area.heightMm - sceneBounds.height * scale) / 2)
  return { scale, schematicTopMm: topMm + Math.max(0, Math.min(centre, slack)), bounds: sceneBounds, pageMarginMm: marginMm }
}

/** A supply drawn in its own frame uses the same two-line feed label as one drawn inside its board. */
function chooseSupplyFramePlacement(
  panelLayout: BottomUpPanelLayout,
  sceneBounds: ExportScene['bounds'],
  paperSize: ExportPaperSize,
) {
  const feedWrap = resolveFeedLabelWrap(panelLayout)
  return feedWrap
    ? { ...placeSupplyFrame(panelLayout, sceneBounds, paperSize, feedWrap), feedLabelLines: feedWrap.lines }
    : { ...placeSupplyFrame(panelLayout, sceneBounds, paperSize, null), feedLabelLines: undefined }
}

/** Scene, pack bounds and packing the export uses for one board (not a detached supply frame). */
function resolveBoardPacking(
  panelLayout: BottomUpPanelLayout,
  paperSize: ExportPaperSize,
  panelTitle?: string,
  allFreeNotes: readonly PaintRect[] = [],
) {
  const packed = getPanelPackedPaintBounds(panelLayout)
  const scene = {
    bounds: packed
      ? { ...packed, space: 'scene' as const }
      : {
          x: panelLayout.frame.x,
          y: panelLayout.frame.y,
          width: panelLayout.frame.width,
          height: panelLayout.frame.height,
          space: 'scene' as const,
        },
  } as ExportScene
  const board = getBoardPackBounds(panelLayout, scene.bounds, allFreeNotes)
  return {
    scene,
    packing: chooseEendraadPacking(panelLayout, board.packBounds, paperSize, panelTitle, null, board.freeNotes),
    freeNotes: board.freeNotes,
  }
}

/**
 * The scale (mm per scene px) the export prints this board at, estimated from the layout alone:
 * `calculateEendraadSlices` packs against the rendered scene's real ink and may reach a little more.
 */
export function getEendraadBoardScale(
  panelLayout: BottomUpPanelLayout,
  paperSize: ExportPaperSize = 'A4',
  panelTitle?: string,
  freeNotes: readonly PaintRect[] = [],
): number {
  return resolveBoardPacking(panelLayout, paperSize, panelTitle, freeNotes).packing.scale
}

/**
 * Fast dialog estimate using packed paint bounds. Uses the same per-panel
 * height-fit scale as export slicing so the predicted page count matches the PDF.
 */
export function estimateEendraadPageCount(
  panelLayouts: BottomUpPanelLayout[],
  paperSize: ExportPaperSize = 'A4',
  getPanelTitle?: (panelLayout: BottomUpPanelLayout) => string,
  getFreeNotes?: (panelLayout: BottomUpPanelLayout) => readonly PaintRect[],
): number {
  return panelLayouts.reduce((count, panelLayout) => {
    if (panelLayout.frameRole === 'supply') return count + 1
    const freeNotes = getFreeNotes?.(panelLayout) ?? []
    const { scene, packing } = resolveBoardPacking(panelLayout, paperSize, getPanelTitle?.(panelLayout), freeNotes)
    return count + getSlicingMetrics(panelLayout, scene, packing.scale, paperSize, packing.marginMm, freeNotes).pageCount
  }, 0)
}

export async function calculateEendraadSlices(
  panelLayout: BottomUpPanelLayout,
  scene: ExportScene,
  scaleOverride?: number,
  paperSize: ExportPaperSize = 'A4',
  panelTitle?: string,
  /** Text boxes of the project's free one-wire notes; the ones this board draws are kept whole on a page. */
  allFreeNotes: readonly PaintRect[] = [],
): Promise<EendraadSlicingResult> {
  const sceneBounds = scene.bounds
  if (panelLayout.frameRole === 'supply') {
    const placement = chooseSupplyFramePlacement(panelLayout, sceneBounds, paperSize)
    return {
      slices: [
        {
          x: placement.bounds.x,
          y: placement.bounds.y,
          width: placement.bounds.width,
          height: placement.bounds.height,
          circuitIds: [],
          schematicTopMm: placement.schematicTopMm,
          pageMarginMm: placement.pageMarginMm,
          ...(placement.feedLabelLines ? { feedLabelLines: placement.feedLabelLines } : {}),
        },
      ],
      globalScale: placement.scale,
      mainBusY: panelLayout.mainBus.y,
    }
  }
  const blocks = getMainBusBlocks(panelLayout)
  const { packBounds, freeNotes } = getBoardPackBounds(panelLayout, sceneBounds, allFreeNotes)
  const cutBans = getFreeNoteCutBans(freeNotes)
  const packing = chooseEendraadPacking(
    panelLayout, packBounds, paperSize, panelTitle, scene.rootNode ? collectSceneInk(scene.rootNode) : null, freeNotes,
  )
  const panelScale = packing.scale
  const schematicTopMm = scaleOverride == null ? packing.schematicTopMm : undefined
  const compactPacked = schematicTopMm != null
  const infoBlockScale = compactPacked ? packing.infoBlockScale : undefined
  const sliceBounds = compactPacked && packing.bounds ? packing.bounds : packBounds
  const globalScale = Math.min(scaleOverride ?? panelScale, EENDRAAD_MAX_SCALE_MM_PER_PX)
  const mainBusY = panelLayout.mainBus.y
  const marginMm = scaleOverride == null ? packing.marginMm : PAGE_MARGIN
  const sliceWidthPx = getSliceWidthPxForScale(globalScale, paperSize, 0, marginMm)
  const overlapPx = getSliceOverlapPx(globalScale)

  if (panelScale < EENDRAAD_MAX_SCALE_MM_PER_PX && scaleOverride == null) {
    exportLog(
      `[Export] Eendraad panel scaled to fit height: ${globalScale.toFixed(6)} mm/px ` +
        `(packHeight=${packBounds.height.toFixed(0)}, max=${EENDRAAD_MAX_SCALE_MM_PER_PX})`
    )
  }
  exportLog(
    `[Export] Eendraad slice scale: globalScale=${globalScale.toFixed(6)} mm/px, ` +
      `sliceWidthPx=${sliceWidthPx.toFixed(0)}, packHeight=${packBounds.height.toFixed(0)}, ` +
      `sceneHeight=${sceneBounds.height.toFixed(0)}, ` +
      `source=${scaleOverride != null ? 'override' : 'panel'}`
  )

  if (blocks.length === 0) {
    return {
      slices: [
        {
          x: sliceBounds.x,
          y: sliceBounds.y,
          width: sliceBounds.width,
          height: sliceBounds.height,
          circuitIds: [],
          schematicTopMm,
          infoBlockScale,
          pageMarginMm: marginMm,
        },
      ],
      globalScale,
      mainBusY,
    }
  }

  const coreSlices = buildCoreSlices(
    blocks, sliceBounds, globalScale, paperSize, compactPacked ? COMPACT_OVERLAP_RESERVE_MM : 0, marginMm, cutBans
  )
  const slices: FrameSlice[] = []
  const allCircuitIds = new Set(blocks.flatMap((b) => b.circuitIds))

  for (const [sliceIndex, coreSlice] of coreSlices.entries()) {
    const circuitIds = blocks
      .filter((b) => b.left < coreSlice.right && b.right > coreSlice.left)
      .flatMap((b) => b.circuitIds)

    slices.push({
      x: coreSlice.left,
      y: sliceBounds.y,
      width: coreSlice.right - coreSlice.left,
      height: sliceBounds.height,
      circuitIds,
      overlapPx,
      pageMarginMm: marginMm,
      schematicTopMm,
      infoBlockScale,
      ...(compactPacked && packing.notePlacements?.[sliceIndex]?.length
        ? { notePlacements: packing.notePlacements[sliceIndex] }
        : {}),
      ...(compactPacked && packing.feedLabelLines ? { feedLabelLines: packing.feedLabelLines } : {}),
    })
  }

  validateSlices(
    slices,
    Array.from(allCircuitIds).map((id) => {
      const b = blocks.find((bl) => bl.circuitIds.includes(id))!
      return { id, x: b.left, right: b.right }
    })
  )
  exportLog(
    `[Export] Eendraad slice result: scale=${globalScale.toFixed(6)} mm/px (use as reference for minimum scale), slices=${slices.length}, ` +
      `widthsPx=${slices.map((slice) => Math.round(slice.width)).join('/')}`
  )
  return { slices, globalScale, mainBusY, ...(compactPacked && packing.trace ? { packingTrace: packing.trace } : {}) }
}

export function validateSlices(
  slices: FrameSlice[],
  circuits: Array<{ id: string; x: number; right: number }>
): void {
  const allCircuitIds = new Set(circuits.map((c) => c.id))
  const slicedCircuitIds = new Set(slices.flatMap((s) => s.circuitIds))
  const missing = Array.from(allCircuitIds).filter((id) => !slicedCircuitIds.has(id))
  if (missing.length > 0) {
    throw new ExportError(
      'SLICE_VALIDATION_FAILED',
      `Missing circuits in slices: ${missing.join(', ')}`
    )
  }
  if (circuits.length > 0) {
    const emptySlices = slices.filter((s) => s.circuitIds.length === 0)
    if (emptySlices.length > 0) {
      throw new ExportError(
        'SLICE_VALIDATION_FAILED',
        `Empty slices detected: ${emptySlices.length}`
      )
    }
  }
}
