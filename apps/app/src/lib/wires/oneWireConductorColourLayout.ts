/**
 * Where a one-wire piece draws the core-colour swatches stamped on it (`segment.conductorColours`).
 * The canvas, the export bounds and the layout reserve all ask here.
 */
import type { WireSegment } from '@/types/schema'
import { getSupplyWireLabelAnchor, getWireLabelOrientationForSegment } from '@/lib/wireTextLabel'
import { conductorColourAbbreviation, type ConductorColourTranslate } from './conductorColourLabels'
import {
  COLOUR_ALONG_MARGIN,
  conductorColourFittingPerRow,
  layoutHorizontalConductorColours,
  layoutVerticalConductorColoursClear,
  measureConductorColours,
  placeAlongAxis,
  type ConductorColourCoreInput,
  type ConductorColourLayout,
} from './conductorColourLayout'
import {
  getOneWireRouteObstacles,
  type OneWireConductorMarkDecorations,
  type OneWireConductorMarkLayout,
} from './oneWireConductorMarkLayout'

const STRAIGHT_TOLERANCE = 0.01

export function conductorColourCoresForSegment(
  segment: Pick<WireSegment, 'conductorColours'>,
  t: ConductorColourTranslate
): ConductorColourCoreInput[] {
  return (segment.conductorColours ?? []).map((core) => ({
    code: core.code,
    label: conductorColourAbbreviation(core, t),
  }))
}

/** Plain-text label of a core without a translator: the code, or the number. */
export const identityColourTranslate: ConductorColourTranslate = (_key, fallback) => fallback

/** True when the horizontal piece's cable caption is drawn above it, which moves the swatches below. */
export function isCaptionAboveSegment(segment: WireSegment): boolean {
  return getWireLabelOrientationForSegment(segment) === 'horizontal'
}

export interface OneWireConductorColourContext {
  /** Route/tube glyph flags, as passed to the conductor mark layout. */
  decorations?: OneWireConductorMarkDecorations
  /** Where the conductor tick marks of the same piece were laid out. */
  marks?: OneWireConductorMarkLayout
  /** Along-wire position of a phase caption beside this piece. */
  phaseLabelAt?: number
  /** Further along-wire intervals the row must clear (a neighbouring lead's domain marker). */
  obstacles?: ReadonlyArray<readonly [number, number]>
}

/** A domotica module drawn horizontally spaces its output wires one column (44 units) apart. */
export const DOMOTICA_OUTPUT_COLOURS_PER_ROW = 4
/** Lower part of a module output taken by the output's own label above the module. */
const DOMOTICA_OUTPUT_LABEL_BAND = 20

/** Most dots per row of a piece: the domotica column cap, or what its length holds. */
export function conductorColourPerRowForSegment(segment: WireSegment, length: number, vertical: boolean): number {
  if (vertical) return segment.domoticaOutputGroup !== undefined ? DOMOTICA_OUTPUT_COLOURS_PER_ROW : 10
  return conductorColourFittingPerRow(length)
}

/** Layout of the swatches for one piece, in the same scene space as the piece's own points. */
export function layoutOneWireConductorColours(
  segment: WireSegment,
  cores: readonly ConductorColourCoreInput[],
  context: OneWireConductorColourContext = {}
): ConductorColourLayout | undefined {
  if (!cores.length) return undefined
  if (segment.type === 'mainBus' || segment.type === 'secondaryBus') return undefined
  const vertical = Math.abs(segment.startPoint.x - segment.endPoint.x) < STRAIGHT_TOLERANCE
  const horizontal = Math.abs(segment.startPoint.y - segment.endPoint.y) < STRAIGHT_TOLERANCE
  if (vertical === horizontal) return undefined

  const routeSigns = context.decorations ? getOneWireRouteObstacles(segment, context.decorations) : []
  const obstacles: Array<[number, number]> = vertical ? [] : [...routeSigns]
  if (context.marks)
    obstacles.push(markInterval(vertical ? context.marks.y : context.marks.x, context.marks.shapes.length))
  if (context.phaseLabelAt !== undefined && vertical)
    obstacles.push([context.phaseLabelAt - 2, context.phaseLabelAt + 10])
  for (const obstacle of context.obstacles ?? []) obstacles.push([obstacle[0], obstacle[1]])
  if (vertical && segment.domoticaOutputGroup !== undefined) {
    const lower = Math.max(segment.startPoint.y, segment.endPoint.y)
    obstacles.push([lower - DOMOTICA_OUTPUT_LABEL_BAND, lower + 1])
  }

  if (vertical) {
    return layoutVerticalConductorColoursClear(
      cores,
      segment.startPoint.x,
      Math.min(segment.startPoint.y, segment.endPoint.y),
      Math.max(segment.startPoint.y, segment.endPoint.y),
      obstacles,
      conductorColourPerRowForSegment(segment, 0, true),
      routeSigns
    )
  }

  const min = Math.min(segment.startPoint.x, segment.endPoint.x)
  const max = Math.max(segment.startPoint.x, segment.endPoint.x)
  const centre = getSupplyWireLabelAnchor(segment)?.x ?? (min + max) / 2
  const perRow = conductorColourPerRowForSegment(segment, max - min, false)
  const half = measureConductorColours(cores, perRow).width / 2
  const straightCentre = (min + max) / 2
  const at =
    placeAlongAxis(straightCentre, half, min + COLOUR_ALONG_MARGIN, max - COLOUR_ALONG_MARGIN, obstacles) ??
    placeAlongAxis(centre, half, min, max, []) ??
    straightCentre
  return layoutHorizontalConductorColours(
    cores,
    at,
    segment.startPoint.y,
    isCaptionAboveSegment(segment) ? 'below' : 'above',
    perRow
  )
}

function markInterval(centre: number, length: number): [number, number] {
  const half = (length + 2) / 2 + COLOUR_ALONG_MARGIN
  return [centre - half, centre + half]
}
