/**
 * A clamp lead that is not drawn: a short stub with an arrow leaves the coil towards where the lead
 * would run, naming the circuit of the meter, and another enters the meter, naming the circuit of
 * the coil.
 */
import type { Point2 } from '@/types/schema'

/** Length of the stub, and size of its arrow head. */
const STUB_LENGTH = 12
const ARROW_LENGTH = 5
const ARROW_HALF_WIDTH = 2.5
/** Room the name takes, and its height. */
export const STUB_TEXT_WIDTH = 64
export const STUB_TEXT_HEIGHT = 8
const TEXT_GAP = 2

export interface LeadStub {
  /** The line, from the thing it leaves to its loose end. */
  line: [Point2, Point2]
  /** The arrow head, as a closed polygon. */
  arrow: Point2[]
  text: { x: number; y: number; width: number; align: 'left' | 'right' | 'center' }
}

type Direction = { x: number; y: number }

/** The unit step of an axis-aligned segment; undefined when it has no length. */
function unitStep(from: Point2, to: Point2): Direction | undefined {
  const dx = to.x - from.x
  const dy = to.y - from.y
  if (dx === 0 && dy === 0) return undefined
  return Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) }
}

function arrowHead(tip: Point2, pointing: Direction): Point2[] {
  const base = { x: tip.x - pointing.x * ARROW_LENGTH, y: tip.y - pointing.y * ARROW_LENGTH }
  const side = { x: -pointing.y * ARROW_HALF_WIDTH, y: pointing.x * ARROW_HALF_WIDTH }
  return [tip, { x: base.x + side.x, y: base.y + side.y }, { x: base.x - side.x, y: base.y - side.y }]
}

function textBeside(end: Point2, away: Direction): LeadStub['text'] {
  if (away.x !== 0) {
    return away.x > 0
      ? { x: end.x + TEXT_GAP, y: end.y - STUB_TEXT_HEIGHT / 2, width: STUB_TEXT_WIDTH, align: 'left' }
      : { x: end.x - TEXT_GAP - STUB_TEXT_WIDTH, y: end.y - STUB_TEXT_HEIGHT / 2, width: STUB_TEXT_WIDTH, align: 'right' }
  }
  return {
    x: end.x - STUB_TEXT_WIDTH / 2,
    y: away.y > 0 ? end.y + TEXT_GAP : end.y - TEXT_GAP - STUB_TEXT_HEIGHT,
    width: STUB_TEXT_WIDTH,
    align: 'center',
  }
}

/**
 * The stub at one end of a lead. `at` is the end's port and `towards` the next point of the lead;
 * `leaving` points the arrow away from the port (at a coil), otherwise into it (at the meter).
 */
function stubAt(at: Point2, towards: Point2, leaving: boolean): LeadStub | null {
  const away = unitStep(at, towards)
  if (!away) return null
  const end = { x: at.x + away.x * STUB_LENGTH, y: at.y + away.y * STUB_LENGTH }
  return {
    line: [at, end],
    arrow: leaving ? arrowHead(end, away) : arrowHead(at, { x: -away.x, y: -away.y }),
    text: textBeside(end, away),
  }
}

/** The stub that leaves a coil, from the lead's route from the meter to the coil. */
export function coilStub(points: readonly Point2[]): LeadStub | null {
  const coil = points[points.length - 1]
  const before = points[points.length - 2]
  return coil && before ? stubAt(coil, before, true) : null
}

/** The stub that enters the meter. */
export function meterStub(points: readonly Point2[]): LeadStub | null {
  const meter = points[0]
  const next = points[1]
  return meter && next ? stubAt(meter, next, false) : null
}
