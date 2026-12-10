/**
 * How a clamp lead is drawn: it hops over every cable it crosses, since it is not connected to
 * it, and disappears under the areas that cover it (a domotica module it had to pass under).
 */
import type { Point2 } from '@/types/schema'
import type { RouteLine, RouteRect } from './oneWireFreeRouting'

export const CLAMP_HOP_RADIUS = 3.5
const HOP_STEPS = 8

type Hop = { from: number; to: number }

/** Where perpendicular cables cross the segment, as distances from its start, merged when close. */
function hopsOn(start: Point2, end: Point2, lines: readonly RouteLine[], radius: number): Hop[] {
  const horizontal = start.y === end.y
  if (!horizontal && start.x !== end.x) return []
  const length = Math.abs(horizontal ? end.x - start.x : end.y - start.y)
  const sign = Math.sign(horizontal ? end.x - start.x : end.y - start.y)
  const at: number[] = []
  for (const line of lines) {
    // Only a cable at right angles to the segment, crossing it strictly inside both.
    const across = horizontal ? line.start.x === line.end.x : line.start.y === line.end.y
    if (!across) continue
    const position = horizontal ? line.start.x : line.start.y
    const level = horizontal ? start.y : start.x
    const low = Math.min(horizontal ? line.start.y : line.start.x, horizontal ? line.end.y : line.end.x)
    const high = Math.max(horizontal ? line.start.y : line.start.x, horizontal ? line.end.y : line.end.x)
    if (!(level > low + 0.5 && level < high - 0.5)) continue
    const distance = (position - (horizontal ? start.x : start.y)) * sign
    // Too close to a bend or an end to hop cleanly.
    if (distance > radius && distance < length - radius) at.push(distance)
  }
  at.sort((a, b) => a - b)
  const hops: Hop[] = []
  for (const distance of at) {
    const last = hops[hops.length - 1]
    if (last && distance - radius <= last.to + 1) last.to = Math.max(last.to, Math.min(distance + radius, length))
    else hops.push({ from: distance - radius, to: distance + radius })
  }
  return hops
}

/** The lead with a half-round hop over each crossed cable: up over a horizontal run, left of a vertical one. */
export function hopClampLead(points: readonly Point2[], lines: readonly RouteLine[], radius = CLAMP_HOP_RADIUS): Point2[] {
  if (points.length < 2) return [...points]
  const result: Point2[] = [points[0]!]
  points.slice(1).forEach((end, index) => {
    const start = points[index]!
    const horizontal = start.y === end.y
    const sign = Math.sign(horizontal ? end.x - start.x : end.y - start.y)
    const along = (distance: number, offset: number): Point2 =>
      horizontal
        ? { x: start.x + sign * distance, y: start.y - offset }
        : { x: start.x - offset, y: start.y + sign * distance }
    for (const hop of hopsOn(start, end, lines, radius)) {
      const middle = (hop.from + hop.to) / 2
      const half = (hop.to - hop.from) / 2
      for (let step = 0; step <= HOP_STEPS; step++) {
        const angle = (Math.PI * step) / HOP_STEPS
        result.push(along(middle - half * Math.cos(angle), radius * Math.sin(angle)))
      }
    }
    result.push(end)
  })
  return result
}

/** Parameter range [enter, leave] of segment a→b inside the rectangle, or null. */
function insideRange(a: Point2, b: Point2, rect: RouteRect): [number, number] | null {
  let enter = 0
  let leave = 1
  const clip = (delta: number, low: number, high: number, origin: number) => {
    if (delta === 0) return origin > low && origin < high
    const t1 = (low - origin) / delta
    const t2 = (high - origin) / delta
    enter = Math.max(enter, Math.min(t1, t2))
    leave = Math.min(leave, Math.max(t1, t2))
    return enter < leave
  }
  if (!clip(b.x - a.x, rect.x, rect.x + rect.width, a.x)) return null
  if (!clip(b.y - a.y, rect.y, rect.y + rect.height, a.y)) return null
  return [enter, leave]
}

/** The visible pieces of a polyline once the covering areas hide what lies under them. */
export function hideUnder(points: readonly Point2[], covers: readonly RouteRect[]): Point2[][] {
  if (!covers.length) return points.length > 1 ? [[...points]] : []
  const pieces: Point2[][] = []
  let current: Point2[] = []
  const flush = () => {
    if (current.length > 1) pieces.push(current)
    current = []
  }
  const at = (a: Point2, b: Point2, t: number): Point2 => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
  points.slice(1).forEach((b, index) => {
    const a = points[index]!
    const hidden = covers
      .map((rect) => insideRange(a, b, rect))
      .filter((range): range is [number, number] => range !== null)
      .sort((x, y) => x[0] - y[0])
    let t = 0
    for (const [enter, leave] of hidden) {
      if (enter > t) {
        if (!current.length) current.push(at(a, b, t))
        current.push(at(a, b, enter))
      }
      if (leave > t) {
        flush()
        t = leave
      }
    }
    if (t < 1) {
      if (!current.length) current.push(at(a, b, t))
      current.push(b)
    }
  })
  flush()
  return pieces
}

/** Every visible piece of the lead, hopping cables and hidden under the covering areas. */
export function clampLeadPieces(
  points: readonly Point2[],
  lines: readonly RouteLine[],
  covers: readonly RouteRect[]
): Point2[][] {
  return hideUnder(hopClampLead(points, lines), covers)
}
