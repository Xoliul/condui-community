/**
 * Builds the scenes of a split situation plan: one overview of the whole floor with its buildings
 * outlined, and detail pages per building.
 *
 * The geometry decisions live in `sitplanSheets/planSitplanSheets.ts` and the page order in
 * `sitplanSheets/sheetPagePlan.ts`; this module reads the prepared Konva scene (symbols, wires,
 * ink raster) and builds the scenes.
 */

import Konva from 'konva'
import { logger } from '@/lib/logger'
import { resolveFloorPxPerMeter } from '@/lib/plan/planScale'
import { resolveSitplanSymbolSizeCm } from '@/lib/plan/sitplanSymbolMetrics'
import { useProjectStore } from '@/stores/projectStore'
import { getExportFontFamily } from '../fontPostProcessor'
import { getPageDimensions, PAGE_MARGIN, resolvePageMarginMm, type ExportPaperSize } from '../pageSizes'
import { planGraphicDescriptorBounds } from '../planGraphicSvgInject'
import { createPreparedExportPage, type PreparedExportPage } from '../preparedExportPage'
import { getPdfContentHeightMm } from '../pdfPageLayout'
import { choosePagePlacement, createFullOccupancyGrid, SITPLAN_COMPACT_CHROME_BELOW_MM, createOccupancyGrid, type OccupancyGrid } from '../sitplanPlacement'
import { planSitplanSheets, type PlannedSitplanSheet, type SitplanSheetPlan } from '../sitplanSheets/planSitplanSheets'
import type { PlanInkGrid, PlanRect, PlanSegment } from '../sitplanSheets/sheetTypes'
import type { ExportPageChrome, ExportScene, SceneBounds, SitplanPagePlacement } from '../types'
import type { SymbolExportDescriptor } from '../symbolSvgInject'

/** The ink raster has at most this many cells on its long side. */
const MAX_INK_CELLS = 2000
/** A cell is never smaller than this many metres of plan. */
const MIN_INK_CELL_M = 0.25
/** The placement grid has at most this many cells on its long side (about 1 mm of an A4 sheet). */
const MAX_OCCUPANCY_CELLS = 240
/** A placement cell is never smaller than this many metres of plan. */
const MIN_OCCUPANCY_CELL_M = 0.05
/** Raster samples per cell side; the cell takes the darkest sample. */
const INK_SAMPLES_PER_CELL = 2
const MAX_WIRE_SEGMENTS = 20000
/** Margin added around each detail sheet, in metres of plan. */
const SHEET_BOUNDS_MARGIN_M = 0.25
const OVERVIEW_STROKE_MM = 0.5
const OVERVIEW_FONT_MM = 3.6
const OVERVIEW_MIN_FONT_MM = 1.4

const OUTLINE_GROUP_NAME = 'sitplan-sheet-outlines'

/** Plan ink raster of the floor being exported, made once when the floor is split. */
const floorInkCache = new Map<string, PlanInkGrid>()

function symbolBox(desc: SymbolExportDescriptor): PlanRect {
  const m = desc.transformMatrix
  if (!m) return { x: desc.x - desc.width / 2, y: desc.y - desc.height / 2, width: desc.width, height: desc.height }
  const corners = [
    [0, 0],
    [desc.width, 0],
    [desc.width, desc.height],
    [0, desc.height],
  ].map(([x, y]) => ({ x: m[0] * x! + m[2] * y! + m[4], y: m[1] * x! + m[3] * y! + m[5] }))
  const xs = corners.map((p) => p.x)
  const ys = corners.map((p) => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

const intersects = (a: PlanRect, b: PlanRect) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

function collectWireSegments(root: Konva.Container): PlanSegment[] {
  const segments: PlanSegment[] = []
  const layer = root.findOne((node: Konva.Node) => node.name() === 'plan-wires-layer') as Konva.Container | undefined
  if (!layer) return segments
  for (const node of layer.find('Line')) {
    const points = (node as Konva.Line).points()
    if (points.length < 4) continue
    const transform = node.getAbsoluteTransform(root)
    for (let i = 0; i + 3 < points.length; i += 2) {
      const a = transform.point({ x: points[i]!, y: points[i + 1]! })
      const b = transform.point({ x: points[i + 2]!, y: points[i + 3]! })
      segments.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y })
      if (segments.length >= MAX_WIRE_SEGMENTS) return segments
    }
  }
  return segments
}

interface InkGridOptions {
  /** Region to rasterise; defaults to the scene's bounds. */
  bounds?: PlanRect
  /** Keep wires, symbol placeholders and labels in the raster (the page's whole drawing). */
  keepOverlays?: boolean
  maxCells?: number
  minCellM?: number
}

/**
 * Rasterises the building plan (no symbols, wires or labels, unless `keepOverlays`) into an
 * ink-density grid. Ink is how much a pixel differs from the page: dark on a light page, bright on
 * a dark one. Returns undefined when the raster cannot be produced; the splitter then works without it.
 */
function buildSitplanInkGrid(scene: ExportScene, unitsPerMeter: number, options: InkGridOptions = {}): PlanInkGrid | undefined {
  let stage: Konva.Stage | undefined
  try {
    const bounds = options.bounds ?? scene.bounds
    const cellSize = Math.max(
      Math.max(bounds.width, bounds.height) / (options.maxCells ?? MAX_INK_CELLS),
      (options.minCellM ?? MIN_INK_CELL_M) * unitsPerMeter
    )
    const cols = Math.max(1, Math.ceil(bounds.width / cellSize))
    const rows = Math.max(1, Math.ceil(bounds.height / cellSize))
    stage = new Konva.Stage({ container: document.createElement('div'), width: 1, height: 1 })
    const layer = new Konva.Layer()
    stage.add(layer)
    const clone = scene.rootNode.clone({ deep: true }) as Konva.Group
    if (!options.keepOverlays) {
      for (const name of ['plan-wires-opacity', 'plan-symbols-opacity', 'plan-symbol-labels']) {
        clone.find(`.${name}`).forEach((node) => node.destroy())
      }
    }
    layer.add(clone)
    const canvas = layer.toCanvas({
      x: bounds.x,
      y: bounds.y,
      width: cols * cellSize,
      height: rows * cellSize,
      pixelRatio: INK_SAMPLES_PER_CELL / cellSize,
    }) as HTMLCanvasElement
    const context = canvas.getContext('2d')
    if (!context) return undefined
    const width = canvas.width
    const height = canvas.height
    const data = context.getImageData(0, 0, width, height).data
    const dark = scene.renderedTheme === 'dark'
    const values = new Float32Array(cols * rows)
    for (let py = 0; py < height; py++) {
      const row = Math.min(rows - 1, Math.floor(py / INK_SAMPLES_PER_CELL))
      for (let px = 0; px < width; px++) {
        const i = (py * width + px) * 4
        const alpha = data[i + 3]! / 255
        if (alpha === 0) continue
        const luminance = (0.2126 * data[i]! + 0.7152 * data[i + 1]! + 0.0722 * data[i + 2]!) / 255
        const ink = alpha * (dark ? luminance : 1 - luminance)
        const cell = row * cols + Math.min(cols - 1, Math.floor(px / INK_SAMPLES_PER_CELL))
        if (ink > values[cell]!) values[cell] = ink
      }
    }
    return { originX: bounds.x, originY: bounds.y, cellSize, cols, rows, values }
  } catch (error) {
    logger.warn('[Export] Could not rasterise the plan for sheet splitting', error)
    return undefined
  } finally {
    stage?.destroy()
  }
}

/**
 * Occupancy of everything the page draws inside `bounds` (walls, wires, labels, symbols and catalog
 * graphics); a full grid when the drawing cannot be rasterised, so the fit stays conservative.
 */
function buildPlacementGrid(scene: ExportScene, bounds: PlanRect, unitsPerMeter: number): OccupancyGrid {
  const ink = buildSitplanInkGrid(scene, unitsPerMeter, { bounds, keepOverlays: true, maxCells: MAX_OCCUPANCY_CELLS, minCellM: MIN_OCCUPANCY_CELL_M })
  if (!ink) return createFullOccupancyGrid(bounds)
  const boxes = [...(scene.symbolExports ?? []).map(symbolBox), ...(scene.planGraphicExports ?? []).map(planGraphicDescriptorBounds)]
  return createOccupancyGrid(ink, boxes)
}

/** Overview label of one sheet: the building name sits outside its frame, the lines (panels and pages) inside. */
export interface SitplanOverviewLabel {
  title: string
  lines: string[]
}

function outlineOverlay(scene: ExportScene, sheets: PlannedSitplanSheet[], labels: SitplanOverviewLabel[], mmPerUnit: number): Konva.Group {
  const dark = scene.renderedTheme === 'dark'
  const stroke = dark ? '#38bdf8' : '#0369a1'
  const labelFill = dark ? '#0f172a' : '#ffffff'
  const group = new Konva.Group({ name: OUTLINE_GROUP_NAME, listening: false })
  const strokeWidth = OVERVIEW_STROKE_MM / mmPerUnit
  const fontSize = OVERVIEW_FONT_MM / mmPerUnit
  sheets.forEach((sheet, index) => {
    const { x, y, width, height } = sheet.rect
    group.add(new Konva.Rect({ x, y, width, height, stroke, strokeWidth, dash: [strokeWidth * 6, strokeWidth * 3], listening: false }))
    const label = labels[index] ?? { title: '', lines: [] }
    let titleInside = false
    if (label.title) {
      const title = new Konva.Text({
        x,
        y: y - fontSize * 1.35 - strokeWidth * 2,
        text: label.title,
        fontFamily: getExportFontFamily(),
        fontStyle: 'bold',
        fontSize: fontSize * 0.9,
        fill: stroke,
        listening: false,
      })
      // Stay on the page: when the frame touches the top of the plan, the name goes just inside it.
      if (title.y() < scene.bounds.y) {
        title.y(y + strokeWidth * 2)
        titleInside = true
      }
      group.add(title)
    }
    if (label.lines.length === 0) return
    const insideTop = titleInside ? fontSize * 1.4 : 0
    const text = new Konva.Text({
      x: x + strokeWidth * 2,
      y: y + strokeWidth * 2 + insideTop,
      text: label.lines.join('\n'),
      fontFamily: getExportFontFamily(),
      fontStyle: 'bold',
      fontSize,
      lineHeight: 1.25,
      fill: stroke,
      padding: fontSize * 0.25,
      listening: false,
    })
    // Shrink the label until it fits inside its sheet, down to a still-legible minimum.
    const natural = text.getSelfRect()
    const fit = Math.min((width - strokeWidth * 4) / natural.width, (height - strokeWidth * 4) / natural.height)
    const scale = Math.max(OVERVIEW_MIN_FONT_MM / OVERVIEW_FONT_MM, Math.min(1, fit))
    if (scale < 1) text.setAttrs({ fontSize: fontSize * scale, padding: fontSize * scale * 0.25 })
    const box = text.getSelfRect()
    group.add(
      new Konva.Rect({
        x: text.x(),
        y: text.y(),
        width: box.width,
        height: box.height,
        fill: labelFill,
        opacity: 0.85,
        listening: false,
      })
    )
    group.add(text)
  })
  return group
}

/** mm per plan unit when the whole scene is fitted to a portrait or landscape content area. */
function estimateMmPerUnit(bounds: SceneBounds, paperSize: ExportPaperSize = 'A4', marginMm = PAGE_MARGIN): number {
  const width = getPageDimensions('portrait').width - marginMm * 2
  // A smaller margin gives the content area that much more room on every side.
  const extra = 2 * (PAGE_MARGIN - marginMm)
  const portrait = Math.min(width / bounds.width, (230 + extra) / bounds.height)
  const landscape = Math.min((267 + extra) / bounds.width, (140 + extra) / bounds.height)
  const enlargement = getPageDimensions('portrait', paperSize).width / getPageDimensions('portrait').width
  return Math.max(portrait, landscape) * enlargement
}

export interface FloorSheetPlan {
  sheets: PlannedSitplanSheet[]
  /** Plan units of margin around each detail page. */
  margin: number
  /** Page margin of the detail pages in mm (15, or 8 when the floor would print below the compact-chrome symbol size). */
  pageMarginMm: number
  /** Info box size of the detail pages relative to the usual one (1, or the dense scale with the 8 mm margin). */
  infoBlockScale: number
}

interface FloorDecision {
  pageMarginMm: number
  infoBlockScale: number
  plan: FloorSheetPlan | null
  /** What the floor's single page prints at; set when the plan could be measured. */
  placement?: SitplanPagePlacement
}

/** One decision per scene (and page chrome): the raster behind it is made once. */
const decisionCache = new WeakMap<ExportScene, { chrome: ExportPageChrome | undefined; decision: FloorDecision }>()

/**
 * One decision per floor, from the placement the page will print with (orientation and offset chosen
 * for the larger plan, fitted around the real title, QR and info box): the usual margin while its
 * symbols print at SITPLAN_COMPACT_CHROME_BELOW_MM or more there, the compact chrome (8 mm margin and
 * the slimmer info box) when they do not. The
 * floor needs sheets only when that same printed symbol size is below the splitter's hard floor.
 */
function decideFloorLayout(scene: ExportScene, floorId: string, chrome?: ExportPageChrome): FloorDecision {
  const cached = decisionCache.get(scene)
  if (cached && cached.chrome === chrome) return cached.decision
  const decision = computeFloorLayout(scene, floorId, chrome)
  decisionCache.set(scene, { chrome, decision })
  return decision
}

function computeFloorLayout(scene: ExportScene, floorId: string, chrome?: ExportPageChrome): FloorDecision {
  const usual = resolvePageMarginMm({ meetsMinimum: true })
  try {
    const floor = useProjectStore.getState().getFloorById(floorId)
    const unitsPerMeter = resolveFloorPxPerMeter(floor)
    if (!unitsPerMeter) return { pageMarginMm: usual, infoBlockScale: 1, plan: null }
    const hasSymbols = Boolean(scene.symbolExports?.length)
    const symbolSizePlanUnits = hasSymbols ? (resolveSitplanSymbolSizeCm(floor) / 100) * unitsPerMeter : 0
    const placement = choosePagePlacement({
      bounds: scene.bounds,
      grid: buildPlacementGrid(scene, scene.bounds, unitsPerMeter),
      symbolSizePlanUnits,
      minSymbolMm: SITPLAN_COMPACT_CHROME_BELOW_MM,
      title: scene.metadata?.exportTitle,
      chrome,
      scaleRuler: true,
    })
    const pageMarginMm = placement.marginMm
    const infoBlockScale = placement.infoBlockScale
    if (!hasSymbols) return { pageMarginMm, infoBlockScale, plan: null, placement }
    const inputAt = (marginMm: number) => ({
      bounds: { x: scene.bounds.x, y: scene.bounds.y, width: scene.bounds.width, height: scene.bounds.height },
      symbolBoxes: scene.symbolExports!.map(symbolBox),
      symbolSizePlanUnits,
      unitsPerMeter,
      printableMm: {
        width: getPageDimensions('portrait', chrome?.paperSize).width - marginMm * 2,
        height: getPdfContentHeightMm('portrait', { hasInfoBlock: true, hasPanelTitle: true, marginMm, paperSize: chrome?.paperSize }),
      },
    })
    const input = { ...inputAt(pageMarginMm), printedSymbolMm: placement.symbolMm }
    floorInkCache.delete(floorId)
    if (!planSitplanSheets(input).split) return { pageMarginMm, infoBlockScale, plan: null, placement }
    const ink = buildSitplanInkGrid(scene, unitsPerMeter)
    const plan: SitplanSheetPlan = planSitplanSheets({ ...input, ink, wires: collectWireSegments(scene.rootNode) })
    if (!plan.split) return { pageMarginMm, infoBlockScale, plan: null, placement }
    if (ink) floorInkCache.set(floorId, ink)
    return { pageMarginMm, infoBlockScale, plan: { sheets: plan.sheets, margin: SHEET_BOUNDS_MARGIN_M * unitsPerMeter, pageMarginMm, infoBlockScale }, placement }
  } catch (error) {
    logger.warn('[Export] Sheet splitting failed; exporting the plan on one page', error)
    return { pageMarginMm: usual, infoBlockScale: 1, plan: null }
  }
}

/** Page margin of a floor's single (unsplit) page; see `decideFloorLayout`. */
export function resolveFloorPageMarginMm(scene: ExportScene, floorId: string, chrome?: ExportPageChrome): number {
  return decideFloorLayout(scene, floorId, chrome).pageMarginMm
}

/**
 * Gives a floor's single page the margin, orientation, scale and offset its decision computed; the
 * composer draws exactly that.
 */
export function applyFloorPagePlacement(scene: ExportScene, floorId: string, chrome?: ExportPageChrome): void {
  const { pageMarginMm, placement } = decideFloorLayout(scene, floorId, chrome)
  scene.pageMarginMm = pageMarginMm
  if (!placement) return
  scene.sitplanPlacement = placement
  scene.preferredOrientation = placement.orientation
}

/**
 * Plans the buildings (sheets) of a floor from its complete scene, or returns null when the floor
 * keeps its single page (or anything about the split fails).
 */
export function planFloorSheets(scene: ExportScene, floorId: string, chrome?: ExportPageChrome): FloorSheetPlan | null {
  return decideFloorLayout(scene, floorId, chrome).plan
}

/** The overview page: the whole floor with every sheet outlined and labelled (one label line list per sheet). */
export function createSitplanOverviewPage(scene: ExportScene, sheets: PlannedSitplanSheet[], labels: SitplanOverviewLabel[], paperSize?: ExportPaperSize): PreparedExportPage {
  const mmPerUnit = estimateMmPerUnit(scene.bounds, paperSize)
  const root = scene.rootNode
  root.add(outlineOverlay(scene, sheets, labels, mmPerUnit))
  return createPreparedExportPage(1, () => scene, () => root.destroy())
}

/** Ink density above which a raster cell counts as drawn plan. */
const CONTENT_INK_THRESHOLD = 0.08

/**
 * Shrinks a building's sheet to what its page actually shows: the plan itself (so a building is never
 * cut off) plus the symbols and wires visible on this page. A panel page whose building rect was
 * stretched by other panels' faraway symbols then no longer prints as a small plan in white space.
 * Returns `area` unchanged when the plan cannot be measured.
 */
function fitAreaToContent(scene: ExportScene, area: PlanRect, symbols: SymbolExportDescriptor[] | undefined, margin: number): PlanRect {
  try {
    const floorId = scene.metadata?.floorId
    const floor = floorId ? useProjectStore.getState().getFloorById(floorId) : undefined
    const unitsPerMeter = resolveFloorPxPerMeter(floor)
    if (!unitsPerMeter) return area
    // The plan itself is the same on every page of the floor: reuse the raster made when it was split.
    const ink = (floorId ? floorInkCache.get(floorId) : undefined) ?? buildSitplanInkGrid(scene, unitsPerMeter)
    if (!ink) return area
    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    const grow = (x1: number, y1: number, x2: number, y2: number) => {
      minX = Math.min(minX, x1)
      minY = Math.min(minY, y1)
      maxX = Math.max(maxX, x2)
      maxY = Math.max(maxY, y2)
    }
    const c0 = Math.max(0, Math.floor((area.x - ink.originX) / ink.cellSize))
    const c1 = Math.min(ink.cols - 1, Math.floor((area.x + area.width - ink.originX) / ink.cellSize))
    const r0 = Math.max(0, Math.floor((area.y - ink.originY) / ink.cellSize))
    const r1 = Math.min(ink.rows - 1, Math.floor((area.y + area.height - ink.originY) / ink.cellSize))
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        if (ink.values[r * ink.cols + c]! < CONTENT_INK_THRESHOLD) continue
        grow(ink.originX + c * ink.cellSize, ink.originY + r * ink.cellSize, ink.originX + (c + 1) * ink.cellSize, ink.originY + (r + 1) * ink.cellSize)
      }
    }
    for (const desc of symbols ?? []) {
      const box = symbolBox(desc)
      grow(box.x, box.y, box.x + box.width, box.y + box.height)
    }
    for (const segment of collectWireSegments(scene.rootNode)) {
      if (!intersects({ x: Math.min(segment.x1, segment.x2), y: Math.min(segment.y1, segment.y2), width: Math.abs(segment.x2 - segment.x1) || 1, height: Math.abs(segment.y2 - segment.y1) || 1 }, area)) continue
      grow(Math.min(segment.x1, segment.x2), Math.min(segment.y1, segment.y2), Math.max(segment.x1, segment.x2), Math.max(segment.y1, segment.y2))
    }
    if (!Number.isFinite(minX)) return area
    const x = Math.max(area.x, minX - margin)
    const y = Math.max(area.y, minY - margin)
    return { x, y, width: Math.min(area.x + area.width, maxX + margin) - x, height: Math.min(area.y + area.height, maxY + margin) - y }
  } catch (error) {
    logger.warn('[Export] Could not fit the sheet to its content', error)
    return area
  }
}

/** The orientation, scale and offset of a detail page at the floor's page margin; undefined when the plan cannot be measured. */
function placeSheetPage(detail: ExportScene, area: PlanRect, title: string, pageMarginMm: number, infoBlockScale: number, chrome?: ExportPageChrome): SitplanPagePlacement | undefined {
  try {
    const floorId = detail.metadata?.floorId
    const floor = floorId ? useProjectStore.getState().getFloorById(floorId) : undefined
    const unitsPerMeter = resolveFloorPxPerMeter(floor)
    if (!floor || !unitsPerMeter) return undefined
    return choosePagePlacement({
      bounds: area,
      grid: buildPlacementGrid(detail, area, unitsPerMeter),
      symbolSizePlanUnits: detail.symbolExports?.length ? (resolveSitplanSymbolSizeCm(floor) / 100) * unitsPerMeter : 0,
      minSymbolMm: SITPLAN_COMPACT_CHROME_BELOW_MM,
      marginMm: pageMarginMm,
      infoBlockScale,
      title,
      chrome,
      scaleRuler: true,
    })
  } catch (error) {
    logger.warn('[Export] Could not place the sheet page; using the usual placement', error)
    return undefined
  }
}

/** One detail page: the part of the scene inside a sheet, titled `title`. Takes ownership of `scene`. */
export function createSitplanSheetPage(scene: ExportScene, rect: PlanRect, margin: number, title: string, pageMarginMm = PAGE_MARGIN, chrome?: ExportPageChrome, infoBlockScale = 1): PreparedExportPage {
  const sheetArea: PlanRect = { x: rect.x - margin, y: rect.y - margin, width: rect.width + 2 * margin, height: rect.height + 2 * margin }
  const symbolExports = scene.symbolExports?.filter((desc) => intersects(symbolBox(desc), sheetArea))
  const area = fitAreaToContent(scene, sheetArea, symbolExports, margin)
  const planGraphicExports = scene.planGraphicExports?.filter((desc) => intersects(planGraphicDescriptorBounds(desc), area))
  const detail: ExportScene = {
    ...scene,
    bounds: { ...area, space: 'scene' },
    preferredOrientation: area.width > area.height ? 'landscape' : 'portrait',
    pageMarginMm,
    symbolExports: symbolExports?.length ? symbolExports : undefined,
    planGraphicExports: planGraphicExports?.length ? planGraphicExports : undefined,
    metadata: { ...scene.metadata, exportTitle: title },
  }
  const placement = placeSheetPage(detail, area, title, pageMarginMm, infoBlockScale, chrome)
  if (placement) {
    detail.sitplanPlacement = placement
    detail.preferredOrientation = placement.orientation
  }
  return createPreparedExportPage(1, () => detail, () => scene.rootNode.destroy())
}
