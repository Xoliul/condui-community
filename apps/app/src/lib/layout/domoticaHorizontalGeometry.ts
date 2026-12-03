import type { Endpoint } from '@/types/schema'
import {
  DOMOTICA_MAX_ENDPOINT_OUTPUTS,
  DOMOTICA_MIN_ENDPOINT_OUTPUTS,
  DOMOTICA_OUTPUT_SPACING,
} from '@/lib/domoticaLayout'

/**
 * Geometry of the horizontal domotica module (`domoticaProps.oneWireLayout === 'horizontal'`).
 *
 * The module is a plain outlined body. Its feed enters at the bottom edge at the anchor column
 * (the leftmost column), and output `index` leaves the TOP edge at `anchor.x + index * COLUMN`,
 * so output 0 is leftmost and the index stays the identity of the output. Children stand above
 * their output, one per `CHAIN_STEP` when an output feeds a chain. A leg after a junction on an
 * output stands in a column of its own right of that output (`leg.row` columns further): every leg
 * widens the body by one column, and later outputs move right past it. `columns[i]` is the number
 * of columns output `i` takes (1 plus its legs); omitted, every output takes one.
 *
 * Pure geometry: no store, DOM or canvas access. The "anchor" is the point where the circuit's
 * branch wire arrives: `{ x: element.position.x, y: branchY }`.
 */

/**
 * Horizontal pitch of one output column. Each output carries an upright number label ("F1.20")
 * beside its wire, so the pitch is wider than the vertical module's 20-unit row spacing; every
 * horizontal path reads this one constant.
 */
export const DOMOTICA_HORIZONTAL_COLUMN_WIDTH = 44
/** Output label: gap right of the port wire, font size, and height of its line box. */
export const DOMOTICA_HORIZONTAL_LABEL_GAP = 4
export const DOMOTICA_HORIZONTAL_LABEL_FONT_SIZE = 11
export const DOMOTICA_HORIZONTAL_LABEL_HEIGHT = 14
/** Label line centre above the top edge of the body. */
export const DOMOTICA_HORIZONTAL_LABEL_RISE = 9
/** Body height, close to the vertical module's `DOMOTICA_BASE_HEIGHT` (26) so both sit alike beside converters. */
export const DOMOTICA_HORIZONTAL_BODY_HEIGHT = 28
/** Module note: font, line height, gap right of the feed wire and below the body (8pt like the vertical note). */
export const DOMOTICA_HORIZONTAL_NOTE_GAP_X = 4
export const DOMOTICA_HORIZONTAL_NOTE_GAP_Y = 1
/** Vertical stub between the branch wire and the bottom edge of the body. */
export const DOMOTICA_HORIZONTAL_FEED_LEAD = 10
/** Distance from the top edge to the first child of an output. */
export const DOMOTICA_HORIZONTAL_OUTPUT_LEAD = 35
/**
 * Extra wire length below a nested module's feed stub, on top of the child lead: room for the parent's
 * output label beside the wire between the parent's port and the nested body.
 */
export const DOMOTICA_HORIZONTAL_NESTED_LEAD = 24
/** A nested module's body is drawn this far inside its columns on each side, so siblings never touch. */
export const DOMOTICA_HORIZONTAL_NESTED_INSET = 4
/** Distance between chained children on one output. */
export const DOMOTICA_HORIZONTAL_CHAIN_STEP = 40

type HorizontalDomoticaCandidate = Pick<Endpoint, 'symbol' | 'domoticaChildProps' | 'domoticaProps'>

/**
 * The single predicate that switches the horizontal paths on. Only a top-level module (not an
 * output of another module) that stores `oneWireLayout: 'horizontal'` qualifies; every other
 * module keeps the vertical drawing. DC-bus and supply restrictions are enforced when the field
 * is set (`properties.edit`), because an endpoint cannot see its branch here.
 */
export function isHorizontalDomotica(
  endpoint: HorizontalDomoticaCandidate | null | undefined
): boolean {
  return (
    endpoint?.symbol === 'domotica' &&
    !endpoint.domoticaChildProps &&
    endpoint.domoticaProps?.oneWireLayout === 'horizontal'
  )
}

/** Whether `endpoint` is a direct output child of a horizontal module in `endpoints`. */
export function isChildOfHorizontalDomotica(
  endpoint: Pick<Endpoint, 'domoticaChildProps'>,
  endpoints: readonly (HorizontalDomoticaCandidate & Pick<Endpoint, 'id'>)[]
): boolean {
  const parentId = endpoint.domoticaChildProps?.parentEndpointId
  if (!parentId) return false
  return endpoints.some((candidate) => candidate.id === parentId && isHorizontalDomotica(candidate))
}

type DrawnHorizontalCandidate = HorizontalDomoticaCandidate & Pick<Endpoint, 'id'>

/**
 * Whether a module is DRAWN horizontal: a top-level module that stores `oneWireLayout: 'horizontal'`
 * (`isHorizontalDomotica`) or a module nested at any depth under one. A nested module stores no layout
 * of its own and follows its top-level module. Rules and commands keep using the stored predicate.
 */
export function isDrawnHorizontalDomotica(
  endpoint: DrawnHorizontalCandidate | null | undefined,
  endpoints: readonly DrawnHorizontalCandidate[]
): boolean {
  let current = endpoint
  const seen = new Set<string>()
  while (current?.symbol === 'domotica') {
    if (isHorizontalDomotica(current)) return true
    const parentId: string | undefined = current.domoticaChildProps?.parentEndpointId
    if (!parentId || seen.has(current.id)) return false
    seen.add(current.id)
    current = endpoints.find((candidate) => candidate.id === parentId)
  }
  return false
}

/** Whether `endpoint` is a direct output child of a module that is drawn horizontal. */
export function isChildOfDrawnHorizontalDomotica(
  endpoint: Pick<Endpoint, 'domoticaChildProps'>,
  endpoints: readonly DrawnHorizontalCandidate[]
): boolean {
  const parentId = endpoint.domoticaChildProps?.parentEndpointId
  if (!parentId) return false
  return isDrawnHorizontalDomotica(endpoints.find((candidate) => candidate.id === parentId), endpoints)
}

export function getHorizontalDomoticaOutputCount(
  endpoint: Pick<Endpoint, 'domoticaProps'>
): number {
  return Math.max(
    DOMOTICA_MIN_ENDPOINT_OUTPUTS,
    Math.min(
      DOMOTICA_MAX_ENDPOINT_OUTPUTS,
      Math.trunc(endpoint.domoticaProps?.endpointCount ?? DOMOTICA_MIN_ENDPOINT_OUTPUTS)
    )
  )
}

export interface HorizontalDomoticaPoint {
  x: number
  y: number
}

export interface HorizontalDomoticaOutputPort extends HorizontalDomoticaPoint {
  index: number
  /** Column of the port counted from the anchor column (0): earlier outputs' leg columns count. */
  column: number
}

export interface HorizontalDomoticaGeometry {
  count: number
  anchor: HorizontalDomoticaPoint
  left: number
  right: number
  top: number
  bottom: number
  width: number
  height: number
  center: HorizontalDomoticaPoint
  /** Where the circuit's branch wire arrives (below the body). */
  feedWirePoint: HorizontalDomoticaPoint
  /** Where the feed stub meets the bottom edge of the body. */
  feedPort: HorizontalDomoticaPoint
  /** Output ports on the top edge, output 0 leftmost. */
  outputs: HorizontalDomoticaOutputPort[]
  /** Columns taken by each output, legs included. */
  columns: number[]
}

/** Columns per output, one at least; missing entries count as a single column. */
export function normalizeHorizontalDomoticaColumns(count: number, columns?: readonly number[]): number[] {
  return Array.from({ length: Math.max(1, count) }, (_, index) => Math.max(1, Math.trunc(columns?.[index] ?? 1)))
}

export function getHorizontalDomoticaBodyWidth(count: number, columns?: readonly number[]): number {
  // Exactly one column per output (and per leg): a one-output body has no empty second column.
  return normalizeHorizontalDomoticaColumns(count, columns).reduce((sum, value) => sum + value, 0) *
    DOMOTICA_HORIZONTAL_COLUMN_WIDTH
}

/** The output count whose body width (legs included) is closest to `width`. */
export function getHorizontalDomoticaCountForWidth(width: number, columns?: readonly number[]): number {
  let best = DOMOTICA_MIN_ENDPOINT_OUTPUTS
  for (let count = DOMOTICA_MIN_ENDPOINT_OUTPUTS; count <= DOMOTICA_MAX_ENDPOINT_OUTPUTS; count++) {
    if (Math.abs(getHorizontalDomoticaBodyWidth(count, columns) - width) <
      Math.abs(getHorizontalDomoticaBodyWidth(best, columns) - width)) best = count
  }
  return best
}

/**
 * Top-left of the module note, relative to the anchor (the feed wire arrival): right of the feed
 * wire, just below the body. The note grows downward, away from the outputs and their children.
 */
export function getHorizontalDomoticaNoteOffset(): HorizontalDomoticaPoint {
  return {
    x: DOMOTICA_HORIZONTAL_NOTE_GAP_X,
    y: -DOMOTICA_HORIZONTAL_FEED_LEAD + DOMOTICA_HORIZONTAL_NOTE_GAP_Y,
  }
}

/** Inset of the body of `endpoint` within its columns: only a module nested under another has one. */
export function getHorizontalDomoticaInset(endpoint: Pick<Endpoint, 'domoticaChildProps'> | undefined): number {
  return endpoint?.domoticaChildProps ? DOMOTICA_HORIZONTAL_NESTED_INSET : 0
}

/** `inset` pulls the body in on both sides; the feed, the ports and the columns stay where they are. */
export function getHorizontalDomoticaGeometry(
  anchor: HorizontalDomoticaPoint,
  count: number,
  columns?: readonly number[],
  inset = 0
): HorizontalDomoticaGeometry {
  const perOutput = normalizeHorizontalDomoticaColumns(count, columns)
  const width = getHorizontalDomoticaBodyWidth(count, perOutput) - 2 * inset
  let column = 0
  const height = DOMOTICA_HORIZONTAL_BODY_HEIGHT
  const left = anchor.x - DOMOTICA_HORIZONTAL_COLUMN_WIDTH / 2 + inset
  const bottom = anchor.y - DOMOTICA_HORIZONTAL_FEED_LEAD
  const top = bottom - height
  return {
    count,
    anchor,
    left,
    right: left + width,
    top,
    bottom,
    width,
    height,
    center: { x: left + width / 2, y: top + height / 2 },
    feedWirePoint: { x: anchor.x, y: anchor.y },
    feedPort: { x: anchor.x, y: bottom },
    outputs: Array.from({ length: count }, (_, index) => {
      const port = { index, column, x: anchor.x + column * DOMOTICA_HORIZONTAL_COLUMN_WIDTH, y: top }
      column += perOutput[index] ?? 1
      return port
    }),
    columns: perOutput,
  }
}

/** Layout nodes and the renderer use the body centre as the node position and its size as bounds. */
export function getHorizontalDomoticaNodeBounds(
  anchor: HorizontalDomoticaPoint,
  count: number,
  columns?: readonly number[],
  inset = 0
): { x: number; y: number; width: number; height: number } {
  const geometry = getHorizontalDomoticaGeometry(anchor, count, columns, inset)
  return { x: geometry.center.x, y: geometry.center.y, width: geometry.width, height: geometry.height }
}

/** Inverse of {@link getHorizontalDomoticaNodeBounds}: the feed anchor of a module node. */
export function getHorizontalDomoticaAnchorFromBounds(bounds: {
  x: number
  y: number
  width: number
  height: number
}, inset = 0): HorizontalDomoticaPoint {
  return {
    x: bounds.x - bounds.width / 2 - inset + DOMOTICA_HORIZONTAL_COLUMN_WIDTH / 2,
    y: bounds.y + bounds.height / 2 + DOMOTICA_HORIZONTAL_FEED_LEAD,
  }
}

/** Offset of chain position `chainIndex` in column `column` from the anchor (y is negative: up). */
export function getHorizontalDomoticaChildOffset(
  column: number,
  chainIndex = 0,
  outputLead = DOMOTICA_HORIZONTAL_OUTPUT_LEAD
): HorizontalDomoticaPoint {
  return {
    x: column * DOMOTICA_HORIZONTAL_COLUMN_WIDTH,
    y:
      -(
        DOMOTICA_HORIZONTAL_FEED_LEAD +
        DOMOTICA_HORIZONTAL_BODY_HEIGHT +
        outputLead
      ) -
      chainIndex * DOMOTICA_HORIZONTAL_CHAIN_STEP,
  }
}

/** Height above the anchor of the highest child centre (or the empty-output stub end) for chains of `chainLength`. */
export function getHorizontalDomoticaUpwardExtent(chainLength: number, outputLead = DOMOTICA_HORIZONTAL_OUTPUT_LEAD): number {
  return -getHorizontalDomoticaChildOffset(0, Math.max(0, chainLength - 1), outputLead).y
}

/** The vertical reserve in output-row units, matching the vertical module's `extra rows` contract. */
export function getHorizontalDomoticaExtraRows(chainLength: number, outputLead = DOMOTICA_HORIZONTAL_OUTPUT_LEAD): number {
  return Math.ceil(getHorizontalDomoticaUpwardExtent(chainLength, outputLead) / DOMOTICA_OUTPUT_SPACING)
}
