/**
 * Geometry of the core-colour swatches beside a one-wire cable (pure, no rendering).
 * Design: apps/app/docs/context/future/conductor-colours.md.
 *
 * One module serves the canvas, the layout reserve (how much room a circuit must make), the
 * bounds and the export, so the drawn row and the room made for it cannot drift apart.
 *
 * Vertical cable: a row of dots whose right edge stops just left of the wire, first core
 * leftmost, codes rotated -90 above each dot. The row's bottom sits just above the lower end
 * of the run (above the breaker). Horizontal cable: the row is centred on the piece, above the
 * wire with its codes above, or below the wire with its codes below when the caption is above.
 * More than {@link COLOUR_MAX_PER_ROW} cores wrap into balanced rows.
 */
import { conductorColourFills, conductorColourOutline, parseConductorColourCode } from './conductorColours'

export const COLOUR_SWATCH_SIZE = 7
export const COLOUR_SWATCH_GAP = 1
export const COLOUR_CODE_FONT_SIZE = 5.5
/** Distance between the dots and the code text. */
export const COLOUR_CODE_GAP = 1
/** Clearance between the wire and the nearest swatch edge. */
export const COLOUR_WIRE_CLEARANCE = 3
/** Clearance along the wire to neighbouring symbols, glyphs and captions. */
export const COLOUR_ALONG_MARGIN = 3
export const COLOUR_MAX_PER_ROW = 10
/** Extra step left when the row stands beside a route or tube sign, which reaches 11 units from the wire. */
export const COLOUR_ROUTE_SIGN_SHIFT = 10
/** Gap between stacked rows. */
export const COLOUR_ROW_GAP = 2
/** Estimated advance of one code character at {@link COLOUR_CODE_FONT_SIZE}. */
export const COLOUR_CODE_CHAR_WIDTH = 3.4

export interface ConductorColourCoreInput {
  /** IEC 60757 code, `NC` for a numbered core without a known colour. */
  code: string
  /** Text printed above the dot: a localized colour abbreviation or the core number. */
  label: string
}

export interface ConductorColourDot {
  x: number
  y: number
  size: number
  code: string
  /** One fill, or two for a core split diagonally (first = upper-left triangle). */
  fills: string[]
  outline: string
}

export interface ConductorColourText {
  text: string
  /** Origin of the -90 rotated text: its first character starts here and it reads upwards. */
  x: number
  y: number
  fontSize: number
  rotation: -90
  /** Length of the text along the reading direction (estimated). */
  length: number
}

export interface ConductorColourRect {
  left: number
  top: number
  right: number
  bottom: number
}

export interface ConductorColourLayout {
  dots: ConductorColourDot[]
  texts: ConductorColourText[]
  bounds: ConductorColourRect
  rows: number
}

export interface ConductorColourMeasure {
  /** Widest row, dots only. */
  width: number
  /** Height of all rows with their codes. */
  height: number
  rows: number
  perRow: number[]
  codeLength: number
}

/** Balanced row sizes: 7 stays 7, 11 becomes 6 + 5, 25 becomes 9 + 8 + 8. */
export function conductorColourRowSizes(count: number, maxPerRow = COLOUR_MAX_PER_ROW): number[] {
  if (count <= 0) return []
  const rows = Math.ceil(count / Math.max(1, Math.min(maxPerRow, COLOUR_MAX_PER_ROW)))
  const base = Math.floor(count / rows)
  const extra = count % rows
  return Array.from({ length: rows }, (_, index) => base + (index < extra ? 1 : 0))
}

export function conductorColourCodeLength(labels: readonly string[]): number {
  const longest = Math.max(0, ...labels.map((label) => label.length))
  return longest * COLOUR_CODE_CHAR_WIDTH
}

export function measureConductorColours(
  cores: readonly ConductorColourCoreInput[],
  maxPerRow = COLOUR_MAX_PER_ROW
): ConductorColourMeasure {
  const perRow = conductorColourRowSizes(cores.length, maxPerRow)
  const codeLength = conductorColourCodeLength(cores.map((core) => core.label))
  const widest = Math.max(0, ...perRow)
  const rowHeight = COLOUR_SWATCH_SIZE + (codeLength > 0 ? COLOUR_CODE_GAP + codeLength : 0)
  return {
    width: widest * COLOUR_SWATCH_SIZE + Math.max(0, widest - 1) * COLOUR_SWATCH_GAP,
    height: perRow.length * rowHeight + Math.max(0, perRow.length - 1) * COLOUR_ROW_GAP,
    rows: perRow.length,
    perRow,
    codeLength,
  }
}

/** Vertical room along the wire a vertical row needs, including clearance to its neighbours. */
export function conductorColourVerticalReserve(
  cores: readonly ConductorColourCoreInput[],
  maxPerRow = COLOUR_MAX_PER_ROW
): number {
  return cores.length ? Math.ceil(measureConductorColours(cores, maxPerRow).height + 2 * COLOUR_ALONG_MARGIN) : 0
}

/** Horizontal room a vertical row takes left of its wire (dots plus clearance). */
export function conductorColourLeftReserve(
  cores: readonly ConductorColourCoreInput[],
  maxPerRow = COLOUR_MAX_PER_ROW
): number {
  return cores.length ? Math.ceil(measureConductorColours(cores, maxPerRow).width + COLOUR_WIRE_CLEARANCE) : 0
}

/** Most dots per row that fit in an along-wire length (never less than one). */
export function conductorColourFittingPerRow(length: number): number {
  return Math.max(1, Math.floor((length - 2 * COLOUR_ALONG_MARGIN + COLOUR_SWATCH_GAP) / (COLOUR_SWATCH_SIZE + COLOUR_SWATCH_GAP)))
}

/** Along-wire length a horizontal row needs. */
export function conductorColourHorizontalReserve(
  cores: readonly ConductorColourCoreInput[],
  maxPerRow = COLOUR_MAX_PER_ROW
): number {
  return cores.length ? Math.ceil(measureConductorColours(cores, maxPerRow).width + 2 * COLOUR_ALONG_MARGIN) : 0
}

/** One dot of a row, at the swatch size unless a compact view asks for another. */
export function makeConductorColourDot(
  core: Pick<ConductorColourCoreInput, 'code'>,
  x: number,
  y: number,
  size = COLOUR_SWATCH_SIZE
): ConductorColourDot {
  return {
    x,
    y,
    size,
    code: core.code,
    fills: conductorColourFills(core.code),
    outline: conductorColourOutline(core.code),
  }
}

function union(bounds: ConductorColourRect | undefined, rect: ConductorColourRect): ConductorColourRect {
  return bounds
    ? {
        left: Math.min(bounds.left, rect.left),
        top: Math.min(bounds.top, rect.top),
        right: Math.max(bounds.right, rect.right),
        bottom: Math.max(bounds.bottom, rect.bottom),
      }
    : rect
}

function sliceRows(cores: readonly ConductorColourCoreInput[], perRow: readonly number[]) {
  const rows: ConductorColourCoreInput[][] = []
  let at = 0
  for (const size of perRow) {
    rows.push(cores.slice(at, at + size))
    at += size
  }
  return rows
}

/**
 * Row(s) left of a vertical wire at `wireX`. `bottomY` is the bottom edge of the lowest row's
 * dots. Rows stack upwards, first core leftmost, rows aligned on the wire side.
 */
export function layoutVerticalConductorColours(
  cores: readonly ConductorColourCoreInput[],
  wireX: number,
  bottomY: number,
  maxPerRow = COLOUR_MAX_PER_ROW
): ConductorColourLayout | undefined {
  if (!cores.length) return undefined
  const measure = measureConductorColours(cores, maxPerRow)
  const rowHeight = COLOUR_SWATCH_SIZE + (measure.codeLength > 0 ? COLOUR_CODE_GAP + measure.codeLength : 0)
  const right = wireX - COLOUR_WIRE_CLEARANCE
  const left = right - measure.width
  const dots: ConductorColourDot[] = []
  const texts: ConductorColourText[] = []
  let bounds: ConductorColourRect | undefined
  sliceRows(cores, measure.perRow).forEach((row, rowIndex) => {
    const rowBottom = bottomY - rowIndex * (rowHeight + COLOUR_ROW_GAP)
    const dotTop = rowBottom - COLOUR_SWATCH_SIZE
    row.forEach((core, index) => {
      const x = left + index * (COLOUR_SWATCH_SIZE + COLOUR_SWATCH_GAP)
      dots.push(makeConductorColourDot(core, x, dotTop))
      if (core.label)
        texts.push({
          text: core.label,
          x: x + (COLOUR_SWATCH_SIZE - COLOUR_CODE_FONT_SIZE) / 2,
          y: dotTop - COLOUR_CODE_GAP,
          fontSize: COLOUR_CODE_FONT_SIZE,
          rotation: -90,
          length: core.label.length * COLOUR_CODE_CHAR_WIDTH,
        })
    })
    const rowWidth = row.length * COLOUR_SWATCH_SIZE + (row.length - 1) * COLOUR_SWATCH_GAP
    bounds = union(bounds, { left, top: rowBottom - rowHeight, right: left + rowWidth, bottom: rowBottom })
  })
  return { dots, texts, bounds: bounds!, rows: measure.perRow.length }
}

/**
 * Row(s) over or under a horizontal wire at `wireY`, centred on `centreX`. `side` 'above' puts
 * the dots over the wire and their codes above them; 'below' mirrors that under the wire.
 */
export function layoutHorizontalConductorColours(
  cores: readonly ConductorColourCoreInput[],
  centreX: number,
  wireY: number,
  side: 'above' | 'below',
  maxPerRow = COLOUR_MAX_PER_ROW
): ConductorColourLayout | undefined {
  if (!cores.length) return undefined
  const measure = measureConductorColours(cores, maxPerRow)
  const rowHeight = COLOUR_SWATCH_SIZE + (measure.codeLength > 0 ? COLOUR_CODE_GAP + measure.codeLength : 0)
  const dots: ConductorColourDot[] = []
  const texts: ConductorColourText[] = []
  let bounds: ConductorColourRect | undefined
  sliceRows(cores, measure.perRow).forEach((row, rowIndex) => {
    const offset = COLOUR_WIRE_CLEARANCE + rowIndex * (rowHeight + COLOUR_ROW_GAP)
    const rowWidth = row.length * COLOUR_SWATCH_SIZE + (row.length - 1) * COLOUR_SWATCH_GAP
    const left = centreX - rowWidth / 2
    // Above: dots then codes upwards. Below: dots, then codes further down.
    const dotTop = side === 'above' ? wireY - offset - COLOUR_SWATCH_SIZE : wireY + offset
    row.forEach((core, index) => {
      const x = left + index * (COLOUR_SWATCH_SIZE + COLOUR_SWATCH_GAP)
      dots.push(makeConductorColourDot(core, x, dotTop))
      if (core.label) {
        const length = core.label.length * COLOUR_CODE_CHAR_WIDTH
        texts.push({
          text: core.label,
          x: x + (COLOUR_SWATCH_SIZE - COLOUR_CODE_FONT_SIZE) / 2,
          // The text reads upwards from its origin, so below the dots the origin is its far end.
          y: side === 'above' ? dotTop - COLOUR_CODE_GAP : dotTop + COLOUR_SWATCH_SIZE + COLOUR_CODE_GAP + length,
          fontSize: COLOUR_CODE_FONT_SIZE,
          rotation: -90,
          length,
        })
      }
    })
    const top = side === 'above' ? dotTop - (rowHeight - COLOUR_SWATCH_SIZE) : dotTop
    bounds = union(bounds, { left, top, right: left + rowWidth, bottom: top + rowHeight })
  })
  return { dots, texts, bounds: bounds!, rows: measure.perRow.length }
}

export function translateConductorColourLayout(
  layout: ConductorColourLayout,
  dx: number,
  dy: number
): ConductorColourLayout {
  return {
    rows: layout.rows,
    dots: layout.dots.map((dot) => ({ ...dot, x: dot.x + dx, y: dot.y + dy })),
    texts: layout.texts.map((text) => ({ ...text, x: text.x + dx, y: text.y + dy })),
    bounds: {
      left: layout.bounds.left + dx,
      right: layout.bounds.right + dx,
      top: layout.bounds.top + dy,
      bottom: layout.bounds.bottom + dy,
    },
  }
}

/** The free along-axis position nearest `centre` where `[centre - half, centre + half]` clears every obstacle. */
export function placeAlongAxis(
  centre: number,
  half: number,
  min: number,
  max: number,
  obstacles: ReadonlyArray<readonly [number, number]>,
  step = 0.5
): number | undefined {
  const clear = (at: number) =>
    at - half >= min - 1e-6 &&
    at + half <= max + 1e-6 &&
    obstacles.every(([a, b]) => at + half <= Math.min(a, b) || at - half >= Math.max(a, b))
  if (clear(centre)) return centre
  for (let delta = step; delta <= max - min; delta += step) {
    if (clear(centre - delta)) return centre - delta
    if (clear(centre + delta)) return centre + delta
  }
  return undefined
}

/**
 * Place a vertical row above the lower end of its run; `obstacles` are along-wire (y) intervals it
 * must clear by climbing. `routeSigns` are the route and tube signs left of the wire: they can fill
 * the whole run, so the row steps aside to their left rather than climb into the row labels.
 */
export function layoutVerticalConductorColoursClear(
  cores: readonly ConductorColourCoreInput[],
  wireX: number,
  runTopY: number,
  runBottomY: number,
  obstacles: ReadonlyArray<readonly [number, number]> = [],
  maxPerRow = COLOUR_MAX_PER_ROW,
  routeSigns: ReadonlyArray<readonly [number, number]> = []
): ConductorColourLayout | undefined {
  const measure = measureConductorColours(cores, maxPerRow)
  if (!cores.length) return undefined
  const preferredBottom = runBottomY - COLOUR_ALONG_MARGIN
  const clears = (bottom: number, spans: ReadonlyArray<readonly [number, number]>) =>
    spans.every(([a, b]) => bottom <= Math.min(a, b) || bottom - measure.height >= Math.max(a, b))
  const fits = (bottom: number) => clears(bottom, obstacles)
  let bottom = preferredBottom
  // Climb past obstacles above the preferred spot; the layout reserve keeps this within the run.
  while (!fits(bottom) && bottom - measure.height - 0.5 >= runTopY) bottom -= 0.5
  const at = fits(bottom) ? bottom : preferredBottom
  const aside = clears(at, routeSigns) ? 0 : COLOUR_ROUTE_SIGN_SHIFT
  return layoutVerticalConductorColours(cores, wireX - aside, at, maxPerRow)
}

/**
 * Placeholder cores of the longest realistic codes, so a reserve never depends on the UI
 * language: a plain colour is at most 3 characters, a two-colour core (or green-yellow) 5, and a
 * numbered core its digits.
 */
export function conductorColourReserveCores(
  colours: ReadonlyArray<{ code: string; number?: number }>
): ConductorColourCoreInput[] {
  return colours.map(({ code, number }) => ({
    code,
    label:
      number !== undefined
        ? String(number)
        : code === 'NC'
          ? ''
          : code === 'GNYE' || parseConductorColourCode(code)?.ring
            ? 'xxxxx'
            : 'xxx',
  }))
}
