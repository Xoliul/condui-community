/**
 * Free orthogonal routing for one-wire links that are not electrical cables (a clamp meter's coil
 * lead). A* over a grid: shortest path with few bends, never through a symbol, never along a cable,
 * crossing one or passing under an `avoid` area only when going around costs much more. Pure and
 * deterministic.
 */
import type { Point2 } from '@/types/schema'

export type RouteDirection = 'right' | 'left' | 'down' | 'up'

export interface RouteRect { x: number; y: number; width: number; height: number }
export interface RouteLine { start: Point2; end: Point2 }

/** A place a route may start or finish, with the direction it points away from its symbol. */
export interface RoutePort { point: Point2; direction: RouteDirection }

export interface FreeRouteRequest {
  from: RoutePort[]
  to: RoutePort[]
  /** The route stays inside this rectangle. */
  bounds: RouteRect
  obstacles: readonly RouteRect[]
  lines: readonly RouteLine[]
  /** Areas the route may pass under, at a cost per unit of length inside them. */
  avoid?: readonly RouteRect[]
}

export interface FreeRoute {
  points: Point2[]
  /** No clear path exists; `points` is a plain elbow that may cross symbols. */
  fallback: boolean
}

const GRID = 10
const STUB = 10
const BEND_COST = 30
/** A crossing is worth going round with four bends and about eight grid steps more. */
const CROSS_COST = 200
const AVOID_COST_PER_UNIT = 8
const LINE_CLEARANCE = 5
const OBSTACLE_PADDING = 3
const SEARCH_MARGIN = 160
const MAX_EXPANSIONS = 60_000

const STEPS: Array<{ direction: RouteDirection; dx: number; dy: number }> = [
  { direction: 'right', dx: 1, dy: 0 },
  { direction: 'left', dx: -1, dy: 0 },
  { direction: 'down', dx: 0, dy: 1 },
  { direction: 'up', dx: 0, dy: -1 },
]
const OPPOSITE = [1, 0, 3, 2]
const directionIndex = (direction: RouteDirection) => STEPS.findIndex((step) => step.direction === direction)

const stubPoint = ({ point, direction }: RoutePort): Point2 => {
  const step = STEPS[directionIndex(direction)]!
  return { x: point.x + step.dx * STUB, y: point.y + step.dy * STUB }
}

function axisValues(min: number, max: number, exact: number[]): number[] {
  const values = new Set<number>(exact.filter((value) => value >= min && value <= max))
  for (let value = Math.ceil(min / GRID) * GRID; value <= max; value += GRID) values.add(value)
  return [...values].sort((a, b) => a - b)
}

/** Index of the first value >= target. */
function lowerBound(values: number[], target: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle]! < target) low = middle + 1
    else high = middle
  }
  return low
}

/** Binary min-heap of search states keyed by estimated total cost, ties by insertion order. */
class Heap {
  private items: Array<[number, number, number]> = []
  private order = 0
  push(cost: number, state: number): void {
    const item: [number, number, number] = [cost, this.order++, state]
    let index = this.items.push(item) - 1
    while (index > 0) {
      const parent = (index - 1) >> 1
      if (!this.less(item, this.items[parent]!)) break
      this.items[index] = this.items[parent]!
      index = parent
    }
    this.items[index] = item
  }
  pop(): number | undefined {
    const top = this.items[0]
    if (!top) return undefined
    const last = this.items.pop()!
    if (this.items.length) {
      let index = 0
      for (;;) {
        let child = index * 2 + 1
        if (child >= this.items.length) break
        if (child + 1 < this.items.length && this.less(this.items[child + 1]!, this.items[child]!)) child++
        if (!this.less(this.items[child]!, last)) break
        this.items[index] = this.items[child]!
        index = child
      }
      this.items[index] = last
    }
    return top[2]
  }
  private less(a: [number, number, number], b: [number, number, number]): boolean {
    return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
  }
}

/** Collapses collinear points. */
function simplify(points: Point2[]): Point2[] {
  const result: Point2[] = []
  for (const point of points) {
    const last = result[result.length - 1]
    if (last && last.x === point.x && last.y === point.y) continue
    const previous = result[result.length - 2]
    if (previous && last && ((previous.x === last.x && last.x === point.x) || (previous.y === last.y && last.y === point.y)))
      result[result.length - 1] = point
    else result.push(point)
  }
  return result
}

function search(request: FreeRouteRequest, window: RouteRect): Point2[] | null {
  const starts = request.from.map(stubPoint)
  const goals = request.to.map(stubPoint)
  const ends = [...starts, ...goals]
  const xs = axisValues(window.x, window.x + window.width, ends.map((point) => point.x))
  const ys = axisValues(window.y, window.y + window.height, ends.map((point) => point.y))
  const width = xs.length
  const cells = width * ys.length
  // Extra cost of the edge leaving a cell rightwards / downwards; Infinity blocks it.
  const across = new Float64Array(cells)
  const down = new Float64Array(cells)

  // Hard obstacles block an edge; avoided areas charge it for its length.
  const mark = (obstacle: RouteRect, perUnit: number) => {
    const left = obstacle.x - OBSTACLE_PADDING
    const right = obstacle.x + obstacle.width + OBSTACLE_PADDING
    const top = obstacle.y - OBSTACLE_PADDING
    const bottom = obstacle.y + obstacle.height + OBSTACLE_PADDING
    // Horizontal edges on rows inside the box that overlap it, and likewise for columns.
    for (let iy = lowerBound(ys, top); iy < ys.length && ys[iy]! <= bottom; iy++) {
      for (let ix = Math.max(0, lowerBound(xs, left) - 1); ix < width - 1 && xs[ix]! < right; ix++)
        if (xs[ix + 1]! > left) across[iy * width + ix]! += perUnit * (xs[ix + 1]! - xs[ix]!)
    }
    for (let ix = lowerBound(xs, left); ix < width && xs[ix]! <= right; ix++) {
      for (let iy = Math.max(0, lowerBound(ys, top) - 1); iy < ys.length - 1 && ys[iy]! < bottom; iy++)
        if (ys[iy + 1]! > top) down[iy * width + ix]! += perUnit * (ys[iy + 1]! - ys[iy]!)
    }
  }
  for (const obstacle of request.obstacles) mark(obstacle, Infinity)
  for (const area of request.avoid ?? []) mark(area, AVOID_COST_PER_UNIT)

  for (const line of request.lines) {
    const horizontal = Math.abs(line.end.x - line.start.x) >= Math.abs(line.end.y - line.start.y)
    const along = horizontal ? xs : ys
    const offsets = horizontal ? ys : xs
    const from = Math.min(horizontal ? line.start.x : line.start.y, horizontal ? line.end.x : line.end.y)
    const to = Math.max(horizontal ? line.start.x : line.start.y, horizontal ? line.end.x : line.end.y)
    const at = horizontal ? line.start.y : line.start.x
    const edgeIndex = (alongIndex: number, offsetIndex: number) =>
      horizontal ? offsetIndex * width + alongIndex : alongIndex * width + offsetIndex
    // Running beside the cable would read as the same cable.
    const parallel = horizontal ? across : down
    for (let o = lowerBound(offsets, at - LINE_CLEARANCE); o < offsets.length && offsets[o]! <= at + LINE_CLEARANCE; o++) {
      for (let a = Math.max(0, lowerBound(along, from) - 1); a < along.length - 1 && along[a]! < to; a++)
        if (along[a + 1]! > from) parallel[edgeIndex(a, o)] = Infinity
    }
    // Crossing it is allowed; charge the one edge that steps over it.
    const crossing = horizontal ? down : across
    const step = lowerBound(offsets, at) - 1
    if (step < 0 || step >= offsets.length - 1) continue
    for (let a = lowerBound(along, from); a < along.length && along[a]! <= to; a++)
      crossing[horizontal ? step * width + a : a * width + step]! += CROSS_COST
  }

  const cellAt = (point: Point2) => lowerBound(ys, point.y) * width + lowerBound(xs, point.x)
  const inside = (point: Point2) =>
    point.x >= window.x && point.x <= window.x + window.width && point.y >= window.y && point.y <= window.y + window.height
  const goalCells = new Map<number, number>()
  goals.forEach((goal, index) => {
    if (inside(goal)) goalCells.set(cellAt(goal), index)
  })
  if (!goalCells.size) return null
  const estimate = (cell: number) => {
    const x = xs[cell % width]!
    const y = ys[Math.floor(cell / width)]!
    return Math.min(...goals.map((goal) => Math.abs(goal.x - x) + Math.abs(goal.y - y)))
  }

  // State: cell * 4 + direction travelled to reach it.
  const cost = new Map<number, number>()
  const parent = new Map<number, number>()
  const startOf = new Map<number, number>()
  const heap = new Heap()
  starts.forEach((start, index) => {
    if (!inside(start)) return
    const state = cellAt(start) * 4 + directionIndex(request.from[index]!.direction)
    cost.set(state, 0)
    startOf.set(state, index)
    heap.push(estimate(cellAt(start)), state)
  })

  let best: { state: number; goal: number; cost: number } | null = null
  const closed = new Set<number>()
  for (let expansions = 0; expansions < MAX_EXPANSIONS; ) {
    const state = heap.pop()
    if (state === undefined) break
    if (closed.has(state)) continue
    closed.add(state)
    expansions++
    const cell = state >> 2
    const heading = state & 3
    const soFar = cost.get(state)!
    if (best && soFar + estimate(cell) >= best.cost) break
    const goal = goalCells.get(cell)
    if (goal !== undefined) {
      // The last stub runs back into the symbol, so arriving any other way adds a bend.
      const approach = OPPOSITE[directionIndex(request.to[goal]!.direction)]!
      if (heading !== OPPOSITE[approach]) {
        const total = soFar + (heading === approach ? 0 : BEND_COST)
        if (!best || total < best.cost) best = { state, goal, cost: total }
      }
    }
    const ix = cell % width
    const iy = Math.floor(cell / width)
    for (let next = 0; next < STEPS.length; next++) {
      if (next === OPPOSITE[heading]) continue
      const { dx, dy } = STEPS[next]!
      const nx = ix + dx
      const ny = iy + dy
      if (nx < 0 || ny < 0 || nx >= width || ny >= ys.length) continue
      const edge = dx ? across[iy * width + Math.min(ix, nx)]! : down[Math.min(iy, ny) * width + ix]!
      if (!Number.isFinite(edge)) continue
      const total = soFar + Math.abs(xs[nx]! - xs[ix]!) + Math.abs(ys[ny]! - ys[iy]!) + edge + (next === heading ? 0 : BEND_COST)
      const nextState = (ny * width + nx) * 4 + next
      if (total >= (cost.get(nextState) ?? Infinity)) continue
      cost.set(nextState, total)
      parent.set(nextState, state)
      heap.push(total + estimate(ny * width + nx), nextState)
    }
  }
  if (!best) return null

  const path: Point2[] = []
  let state = best.state
  for (;;) {
    const cell = state >> 2
    path.push({ x: xs[cell % width]!, y: ys[Math.floor(cell / width)]! })
    const previous = parent.get(state)
    if (previous === undefined) break
    state = previous
  }
  path.reverse()
  return [request.from[startOf.get(state)!]!.point, ...path, request.to[best.goal]!.point]
}

function intersect(a: RouteRect, b: RouteRect): RouteRect {
  const x = Math.max(a.x, b.x)
  const y = Math.max(a.y, b.y)
  return { x, y, width: Math.min(a.x + a.width, b.x + b.width) - x, height: Math.min(a.y + a.height, b.y + b.height) - y }
}

export function routeFreeLink(request: FreeRouteRequest): FreeRoute {
  const ends = [...request.from, ...request.to].map((port) => port.point)
  const minX = Math.min(...ends.map((point) => point.x)) - SEARCH_MARGIN
  const minY = Math.min(...ends.map((point) => point.y)) - SEARCH_MARGIN
  const near = {
    x: minX,
    y: minY,
    width: Math.max(...ends.map((point) => point.x)) + SEARCH_MARGIN - minX,
    height: Math.max(...ends.map((point) => point.y)) + SEARCH_MARGIN - minY,
  }
  // A short search around both ends first; the whole board only when that is walled off.
  const path = search(request, intersect(near, request.bounds)) ?? search(request, request.bounds)
  if (path) return { points: simplify(path), fallback: false }
  const from = request.from[0]!.point
  const to = request.to[0]!.point
  return { points: simplify([from, { x: to.x, y: from.y }, to]), fallback: true }
}
