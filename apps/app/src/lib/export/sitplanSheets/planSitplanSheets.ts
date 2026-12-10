import { computeMaxSheetSize, splitPlanIntoSheets, type PlanInkGrid, type PlanRect, type PlanSegment } from './splitPlanIntoSheets'

/** Smallest symbol (mm on paper) a sheet may print at; the splitter's normal sheet size. */
export const SITPLAN_MIN_SYMBOL_MM = 2.5
/** The splitter's absolute floor is `maxSheet x HARD_FACTOR` (about 1.56 mm symbols). */
export const SITPLAN_HARD_SHEET_FACTOR = 1.6
/** Plan metres of margin around the content of each detail sheet. */
export const SITPLAN_SHEET_PADDING_M = 1

export interface SitplanSheetPlanInput {
  /** Whole-floor export bounds (plan units). */
  bounds: PlanRect
  symbolBoxes: PlanRect[]
  wires?: PlanSegment[]
  ink?: PlanInkGrid
  /** Symbol edge length in plan units. */
  symbolSizePlanUnits: number
  /** Plan units per metre. */
  unitsPerMeter: number
  /** Printable plan area of a detail page, in mm. */
  printableMm: { width: number; height: number }
  /**
   * Symbol edge in mm that the whole floor prints at on one page (see `choosePagePlacement`). When
   * given it alone decides whether the floor needs sheets, so the decision and the print agree.
   */
  printedSymbolMm?: number
}

export interface PlannedSitplanSheet {
  /** 1-based label shown on the overview and in the detail title. */
  number: number
  rect: PlanRect
  symbolCount: number
}

export type SitplanSheetPlan = { split: false } | { split: true; sheets: PlannedSitplanSheet[] }

const fitsEither = (w: number, h: number, max: { width: number; height: number }) =>
  (w <= max.width && h <= max.height) || (w <= max.height && h <= max.width)

/**
 * Decides whether a floor needs detail sheets. The floor stays one page while the whole of it
 * prints with symbols of at least ~1.56 mm; otherwise the symbol-driven splitter produces the
 * sheets, even when that is a single one (a campus with one symbol gets overview + one detail
 * page, so the symbol stays readable). Sheets come in reading order (top to bottom, left to right).
 */
export function planSitplanSheets(input: SitplanSheetPlanInput): SitplanSheetPlan {
  const { bounds, symbolBoxes, symbolSizePlanUnits, unitsPerMeter } = input
  if (symbolBoxes.length === 0) return { split: false }
  if (!(symbolSizePlanUnits > 0) || !(unitsPerMeter > 0)) return { split: false }
  const maxSheet = computeMaxSheetSize({ printableMm: input.printableMm, symbolSizePlanUnits, minSymbolMm: SITPLAN_MIN_SYMBOL_MM })
  const hardMaxSheet = { width: maxSheet.width * SITPLAN_HARD_SHEET_FACTOR, height: maxSheet.height * SITPLAN_HARD_SHEET_FACTOR }
  if (input.printedSymbolMm !== undefined) {
    if (input.printedSymbolMm >= SITPLAN_MIN_SYMBOL_MM / SITPLAN_HARD_SHEET_FACTOR) return { split: false }
  } else if (fitsEither(bounds.width, bounds.height, hardMaxSheet)) return { split: false }

  const padding = SITPLAN_SHEET_PADDING_M * unitsPerMeter
  const result = splitPlanIntoSheets({
    bounds,
    symbols: symbolBoxes,
    wires: input.wires,
    ink: input.ink,
    maxSheet,
    hardMaxSheet,
    unitsPerMeter,
    padding,
  })
  if (result.sheets.length === 0) return { split: false }
  const ordered = [...result.sheets].sort((a, b) => {
    const rowTolerance = Math.min(a.rect.height, b.rect.height) / 2
    return Math.abs(a.rect.y - b.rect.y) > rowTolerance ? a.rect.y - b.rect.y : a.rect.x - b.rect.x
  })
  return {
    split: true,
    sheets: ordered.map((sheet, i) => ({ number: i + 1, rect: sheet.rect, symbolCount: sheet.symbolCount })),
  }
}
