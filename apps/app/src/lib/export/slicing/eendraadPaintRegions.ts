/**
 * Painted extents of a one-wire board, used only by export page packing.
 *
 * Compact packing collides these rectangles with the title, QR and info box. They
 * follow what is really painted: each circuit's own trunk (a parent circuit no
 * longer unions every nested circuit), the supply pieces, thin bus lines, and every
 * circuit note as its own rectangle. Nothing here changes the editor drawing.
 */

import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import { LAYOUT_CONSTANTS, MAIN_BUS_RENDER_STROKE_WIDTH } from '@/lib/layout/bottomUpLayout'
import { getCircuitNotesPaintBounds } from '@/lib/layout/circuitNoteMetrics'
import { getTrunkOwnBranches } from '@/lib/layout/circuitColumns'
import { getCircuitTrunkPaintedEnvelope } from '@/lib/layout/trunkPaintedEnvelope'
import type { FeedLabelWrap } from './eendraadFeedLabel'
import type { SceneInk } from './eendraadSceneInk'

export interface PaintRect {
  x: number
  y: number
  width: number
  height: number
}

/** Another column of a circuit that a vertical note can sit over instead of its own. */
export interface NoteColumn {
  /** Note anchor over this column: its trunk, and 26 px above the column's top row. */
  anchorX: number
  anchorY: number
}

/** A painted circuit note and the room it has to be moved, or wrapped, in export. */
export interface NotePaint {
  circuitId: string
  /** The note text, as drawn today. */
  label: string
  /** The circuit's other columns, highest headroom (lowest top row) first. */
  columns: NoteColumn[]
  anchorX: number
  /** Anchor y: the end of a vertical note's text, where the circuit's own paint begins. */
  anchorY: number
  /** Painted rectangle including the note's own 8 px ink padding. */
  rect: PaintRect
  /** Horizontal extent of the note's own circuit; a shifted note stays inside it. */
  limitLeft: number
  limitRight: number
  orientation: 'horizontal' | 'vertical'
}

export interface EendraadPaintModel {
  /** Everything painted except notes. */
  regions: PaintRect[]
  /** Fine own-paint rectangles (symbols, branch rows) used to keep a shifted note clear. */
  pieces: PaintRect[]
  notes: NotePaint[]
  /** Free one-wire notes of the board (their drawn text boxes); also in `regions`, `pieces` and `ink`. */
  freeNotes?: PaintRect[]
  /** Top of everything painted except notes. */
  regionsTop: number
  /** Painted feed label (as it will be drawn), when real ink supplied one. */
  feedLabel?: PaintRect
  /** Only what is really painted (scene ink, artwork, feed label), without reserved blocks; set with real ink. */
  ink?: PaintRect[]
  /** Tight top/bottom of all painted content; x range is left to the caller. */
  top: number
  bottom: number
}

const SYMBOL = LAYOUT_CONSTANTS.SYMBOL_SIZE
/** Room under the main bus for feed markers and captions that hang below the line. */
const BUS_LINE_PAD_BELOW = 12
/** Secondary-bus reference arrows hang just below the line. */
const SECONDARY_BUS_PAD_BELOW = 24

function isFiniteRect(rect: PaintRect): boolean {
  return (
    Number.isFinite(rect.x) && Number.isFinite(rect.y) &&
    Number.isFinite(rect.width) && Number.isFinite(rect.height) &&
    rect.width > 0 && rect.height > 0
  )
}

/**
 * A reserved feed-stub block is only painted when stub stacks or split rails exist;
 * an empty one is just the bus line, which has its own thin rectangle.
 */
function isLayoutBlockPainted(panelLayout: BottomUpPanelLayout, block: { kind: string; label: string }): boolean {
  if (block.kind !== 'supply-stub' || block.label !== 'feed stub clearance') return true
  return (panelLayout.panelLocalFeedStubStacks?.length ?? 0) > 0 || panelLayout.inlineEmptySplitRails === true
}

/**
 * Painted supply and bus rectangles of one layout. One helper serves a supply drawn
 * inside its board and a supply drawn in its own frame: both lay these pieces out
 * with the same data (assembly blocks, supply, ground and devices, the bus line).
 */
export function getSupplyPaintRects(
  panelLayout: BottomUpPanelLayout,
  feedWrap: FeedLabelWrap | null = null,
  /** Room under the bus line; real ink (feed markers, captions) makes the blanket pad unnecessary. */
  busPadBelow = BUS_LINE_PAD_BELOW,
): PaintRect[] {
  const rects: PaintRect[] = []
  for (const block of panelLayout.layoutBlocks ?? []) {
    if (block.kind === 'info-block' || block.debugVisible === false) continue
    if (!isLayoutBlockPainted(panelLayout, block)) continue
    // A feed label on two lines narrows the assembly from its left edge.
    const saved = feedWrap && block.kind === 'supply-assembly' && block.x === feedWrap.assemblyLeft
      ? feedWrap.savedLeftPx
      : 0
    rects.push({ x: block.x + saved, y: block.y, width: block.width - saved, height: block.height })
  }
  for (const point of [panelLayout.supply, panelLayout.ground, ...(panelLayout.supplyDevices ?? [])]) {
    if (point) rects.push({ x: point.x - 30, y: point.y - 30, width: 60, height: 60 })
  }
  const bus = panelLayout.mainBus
  if (bus && bus.width > 0) {
    rects.push({
      x: bus.x - MAIN_BUS_RENDER_STROKE_WIDTH / 2,
      y: bus.y - MAIN_BUS_RENDER_STROKE_WIDTH / 2,
      width: bus.width + MAIN_BUS_RENDER_STROKE_WIDTH,
      height: MAIN_BUS_RENDER_STROKE_WIDTH + busPadBelow,
    })
  }
  return rects.filter(isFiniteRect)
}

/**
 * A circuit drawn in columns has one trunk per column. Its note sits over the column
 * of its own trunk; export may put it over another, 26 px above that column's top, so
 * it hangs lower when that column is shorter. A column's top is its highest row or
 * trunk device, the same things the layout stacks the note above.
 */
function getOtherColumns(
  panelLayout: BottomUpPanelLayout,
  note: { circuitId: string; x: number; y: number },
): NoteColumn[] {
  const branches = (panelLayout.branches ?? []).filter(
    (branch) => branch.circuitId === note.circuitId && Number.isFinite(branch.trunkX) && Number.isFinite(branch.branchY),
  )
  const own = getTrunkOwnBranches(branches)
  if (own.length === 0) return []
  const ownKey = Math.round(own.reduce((top, branch) => (branch.branchY < top.branchY ? branch : top)).trunkX)
  const trunkDevices = (panelLayout.elements ?? []).filter(
    (element) => element.circuitId === note.circuitId && element.type === 'trunkDevice',
  )
  const columns = new Map<number, { x: number; top: number }>()
  for (const branch of branches) {
    const key = Math.round(branch.trunkX)
    const column = columns.get(key)
    if (!column) columns.set(key, { x: branch.trunkX, top: branch.branchY })
    else column.top = Math.min(column.top, branch.branchY)
  }
  // A device stacked on a column's trunk raises that column's top by half its height.
  for (const device of trunkDevices) {
    const column = columns.get(Math.round(device.position.x))
    if (column) column.top = Math.min(column.top, device.position.y - SYMBOL / 2)
  }
  // The layout puts the note 26 px above the circuit's highest column top; a column's note keeps that distance.
  const highest = Math.min(...[...columns.values()].map((column) => column.top))
  return [...columns.entries()]
    .filter(([key]) => key !== ownKey)
    .map(([, column]) => ({ anchorX: column.x, anchorY: note.y + (column.top - highest) }))
    .sort((x, y) => y.anchorY - x.anchorY || x.anchorX - y.anchorX)
}

/**
 * Symbol artwork of one element, as painted: the layout does not hold it in the scene's
 * shapes. Wires, labels and text are scene ink; this only adds the symbol itself.
 */
function getElementArtworkRect(element: BottomUpPanelLayout['elements'][number]): PaintRect | null {
  if (!['protection', 'rcd', 'endpoint', 'trunkDevice'].includes(element.type)) return null
  const width = element.width ?? SYMBOL
  const height = element.height ?? SYMBOL
  return { x: element.position.x - width / 2, y: element.position.y - height / 2, width, height }
}

/** The painted feed label: one line as drawn, or two narrower lines right aligned at the same place. */
function getFeedLabelInk(label: PaintRect, feedWrap: FeedLabelWrap | null): PaintRect {
  if (!feedWrap) return label
  const saved = Math.min(feedWrap.savedLeftPx, label.width)
  return { x: label.x + saved, y: label.y - label.height / 2, width: label.width - saved, height: label.height * 2 }
}

export function buildEendraadPaintModel(
  panelLayout: BottomUpPanelLayout,
  feedWrap: FeedLabelWrap | null = null,
  ink: SceneInk | null = null,
  /** Free notes the PDF redraws as text; they are in neither the scene's ink nor the layout. */
  freeNotes: readonly PaintRect[] = [],
): EendraadPaintModel {
  const regions: PaintRect[] = []
  const pieces: PaintRect[] = []
  const notes: NotePaint[] = []

  for (const circuitLayout of ink ? [] : panelLayout.circuits) {
    const circuitId = circuitLayout.circuit.id
    const envelope = getCircuitTrunkPaintedEnvelope(panelLayout, circuitLayout, {
      ownOnly: true,
      excludeNotes: true,
    })
    const ownElements = (panelLayout.elements ?? []).filter((element) => element.circuitId === circuitId)
    const ownBranches = (panelLayout.branches ?? []).filter((branch) => branch.circuitId === circuitId)
    for (const element of ownElements) {
      pieces.push({ x: element.position.x - SYMBOL, y: element.position.y - SYMBOL, width: 2 * SYMBOL, height: 2 * SYMBOL })
    }
    for (const branch of ownBranches) {
      pieces.push({
        x: branch.branchX - SYMBOL,
        y: branch.branchY - SYMBOL,
        width: Math.max(0, branch.branchWidth) + 2 * SYMBOL,
        height: 2 * SYMBOL,
      })
    }

    const hasChildren = panelLayout.circuits.some((other) => other.parentCircuit?.id === circuitId)
    if (!hasChildren) {
      regions.push(envelope)
      continue
    }
    // A parent's own paint (its RCD, label and branch) sits at its left edge; nested
    // circuits bring their own regions. Only its secondary bus spans the whole group.
    let right = circuitLayout.x
    for (const piece of pieces.slice(pieces.length - ownElements.length - ownBranches.length)) {
      right = Math.max(right, piece.x + piece.width)
    }
    regions.push({ x: circuitLayout.x, y: envelope.y, width: Math.max(1, right - circuitLayout.x), height: envelope.height })
    if (circuitLayout.secondaryBusY != null) {
      regions.push({
        x: circuitLayout.x,
        y: circuitLayout.secondaryBusY - MAIN_BUS_RENDER_STROKE_WIDTH,
        width: circuitLayout.width,
        height: MAIN_BUS_RENDER_STROKE_WIDTH + SECONDARY_BUS_PAD_BELOW,
      })
    }
  }

  let feedLabel: PaintRect | undefined
  let paintedInk: PaintRect[] | undefined
  const supplyRects = getSupplyPaintRects(panelLayout, feedWrap, ink ? 0 : undefined)
  regions.push(...supplyRects)
  pieces.push(...supplyRects)
  if (ink) {
    // What is really painted: scene shapes and text, the symbol artwork, and the feed label as it will be drawn.
    const painted = [...ink.rects]
    for (const element of panelLayout.elements ?? []) {
      const artwork = getElementArtworkRect(element)
      if (artwork) painted.push(artwork)
    }
    if (ink.feedLabel) {
      feedLabel = getFeedLabelInk(ink.feedLabel, feedWrap)
      painted.push(feedLabel)
    }
    const finite = painted.filter(isFiniteRect)
    regions.push(...finite)
    pieces.push(...finite)
    paintedInk = finite
  }
  const freeNoteInk = freeNotes.filter(isFiniteRect)
  regions.push(...freeNoteInk)
  pieces.push(...freeNoteInk)
  if (paintedInk) paintedInk = [...paintedInk, ...freeNoteInk]

  for (const note of panelLayout.circuitNotes ?? []) {
    if (note.notesVisible === false || !note.label.trim()) continue
    const paint = getCircuitNotesPaintBounds(note.label, note.notesOrientation)
    const owner = panelLayout.circuits.find((candidate) => candidate.circuit.id === note.circuitId)
    notes.push({
      circuitId: note.circuitId,
      label: note.label,
      columns: note.notesOrientation === 'vertical' ? getOtherColumns(panelLayout, note) : [],
      anchorX: note.x,
      anchorY: note.y,
      rect: { x: note.x + paint.left, y: note.y + paint.top, width: paint.width, height: paint.height },
      limitLeft: owner ? owner.x : note.x + paint.left,
      limitRight: owner ? owner.x + owner.width : note.x + paint.right,
      orientation: note.notesOrientation,
    })
  }

  const regionsTop = Math.min(...regions.filter(isFiniteRect).map((rect) => rect.y))
  let top = Number.POSITIVE_INFINITY
  let bottom = Number.NEGATIVE_INFINITY
  for (const rect of [...regions, ...notes.map((note) => note.rect)]) {
    if (!isFiniteRect(rect)) continue
    top = Math.min(top, rect.y)
    bottom = Math.max(bottom, rect.y + rect.height)
  }
  return { regions: regions.filter(isFiniteRect), pieces, notes, freeNotes: freeNoteInk, regionsTop, top, bottom, ...(feedLabel ? { feedLabel } : {}), ...(paintedInk ? { ink: paintedInk } : {}) }
}
