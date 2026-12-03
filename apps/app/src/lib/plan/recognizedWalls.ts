import { nanoid } from 'nanoid'
import type { Door, FloorPlan, Point2, Stair, Wall, Window } from '@/types/schema'
import { PLAN_STAIR_DEFAULT_STEP_DEPTH_CM } from '@/constants/planConstants'
import type { VisionPlanReviewPage } from '@/lib/vision/visionReviewApi'
import { getWallNormalSide, resolveDoorDirectionForHinge } from './doorSwingGeometry'
import { cleanRecognizedWalls, type RecognizedWallStrip } from './cleanRecognizedWalls'

function validPoint(point: Point2 | undefined): point is Point2 {
  return (
    !!point &&
    Number.isFinite(point.x) &&
    Number.isFinite(point.y) &&
    point.x >= 0 &&
    point.x <= 1 &&
    point.y >= 0 &&
    point.y <= 1
  )
}

/** The parts of a recognized page that become floor-plan geometry. */
export type RecognizedWallsPage = Pick<
  VisionPlanReviewPage,
  'width' | 'height' | 'walls' | 'windows' | 'doors' | 'stairs'
>

/** Recognised stairs below this confidence are most likely furniture or hatching. */
const MIN_STAIR_CONFIDENCE = 0.3

/**
 * Turns a recognised stair outline into a straight stair: a centre line along the travel
 * direction (or the outline's long axis) with the outline's width across it.
 */
function recognizedStairToStair(
  item: NonNullable<RecognizedWallsPage['stairs']>[number],
  floorId: string,
  toCanvas: (point: Point2) => Point2,
  pxPerMeter: number,
  newId: () => string
): Stair | null {
  if (item.confidence != null && item.confidence < MIN_STAIR_CONFIDENCE) return null
  const outline = (item.outline ?? []).filter(validPoint).map(toCanvas)
  if (outline.length < 3) return null
  const centroid = {
    x: outline.reduce((sum, p) => sum + p.x, 0) / outline.length,
    y: outline.reduce((sum, p) => sum + p.y, 0) / outline.length,
  }
  const from = item.travelFrom && validPoint(item.travelFrom) ? toCanvas(item.travelFrom) : null
  const to = item.travelTo && validPoint(item.travelTo) ? toCanvas(item.travelTo) : null
  let dir: Point2 | null = null
  const hasTravel = !!from && !!to && Math.hypot(to.x - from.x, to.y - from.y) > 1
  if (from && to && hasTravel) {
    const length = Math.hypot(to.x - from.x, to.y - from.y)
    dir = { x: (to.x - from.x) / length, y: (to.y - from.y) / length }
  } else {
    // Principal axis of the outline's covariance.
    let sxx = 0, syy = 0, sxy = 0
    for (const p of outline) {
      sxx += (p.x - centroid.x) ** 2
      syy += (p.y - centroid.y) ** 2
      sxy += (p.x - centroid.x) * (p.y - centroid.y)
    }
    const angle = 0.5 * Math.atan2(2 * sxy, sxx - syy)
    dir = { x: Math.cos(angle), y: Math.sin(angle) }
  }
  const normal = { x: -dir.y, y: dir.x }
  let minAlong = Infinity, maxAlong = -Infinity, minAcross = Infinity, maxAcross = -Infinity
  for (const p of outline) {
    const along = (p.x - centroid.x) * dir.x + (p.y - centroid.y) * dir.y
    const across = (p.x - centroid.x) * normal.x + (p.y - centroid.y) * normal.y
    minAlong = Math.min(minAlong, along)
    maxAlong = Math.max(maxAlong, along)
    minAcross = Math.min(minAcross, across)
    maxAcross = Math.max(maxAcross, across)
  }
  const width = maxAcross - minAcross
  const run = maxAlong - minAlong
  if (width < 0.3 * pxPerMeter || run < 0.5 * pxPerMeter) return null
  const midAcross = (minAcross + maxAcross) / 2
  const origin = { x: centroid.x + normal.x * midAcross, y: centroid.y + normal.y * midAcross }
  const at = (along: number): Point2 => ({
    x: origin.x + dir.x * along,
    y: origin.y + dir.y * along,
  })
  return {
    id: newId(),
    floorId,
    points: [at(minAlong), at(maxAlong)],
    width,
    stepDepth: (PLAN_STAIR_DEFAULT_STEP_DEPTH_CM / 100) * pxPerMeter,
    cornerStyle: 'sharp',
    cornerMode: 'turn',
    ...(hasTravel ? { showUpArrow: true, invertUpArrow: false } : {}),
  }
}

export function recognizedWallsToFloorPlan(
  page: RecognizedWallsPage,
  floorId: string,
  imageSize: { width: number; height: number },
  imageOffset: Point2 = { x: 0, y: 0 },
  existing?: FloorPlan,
  pxPerMeter = 100,
  newId: () => string = nanoid
): FloorPlan {
  if (page.width <= 0 || page.height <= 0 || imageSize.width <= 0 || imageSize.height <= 0) {
    throw new Error('The recognized plan has invalid dimensions.')
  }
  const walls: Wall[] = [...(existing?.walls ?? [])]
  const sourceWallIds: Array<string | undefined> = []
  const samePoint = (a: Point2, b: Point2) => Math.hypot(a.x - b.x, a.y - b.y) <= 1
  const toCanvas = (point: Point2): Point2 => ({
    x: imageOffset.x + point.x * imageSize.width,
    y: imageOffset.y + point.y * imageSize.height,
  })
  const strips: RecognizedWallStrip[] = []
  for (const [index, item] of page.walls.entries()) {
    if (!validPoint(item.start) || !validPoint(item.end)) continue
    const start = toCanvas(item.start)
    const end = toCanvas(item.end)
    if (samePoint(start, end)) continue
    strips.push({ sourceIndex: index, points: [start, end],
      thickness: item.thicknessPx && Number.isFinite(item.thicknessPx)
        ? Math.max(2, item.thicknessPx * imageSize.width / page.width * 100 / pxPerMeter)
        : undefined })
  }
  const openingWallIndices = new Set([...page.doors ?? [], ...page.windows]
    .flatMap((opening) => opening.supportWallIndex == null ? [] : [opening.supportWallIndex]))
  for (const strip of cleanRecognizedWalls(strips, openingWallIndices, pxPerMeter)) {
    const index = strip.sourceIndex
    const [start, end] = strip.points
    const matching = walls.find(
        (wall) =>
          wall.points.length === 2 &&
          ((samePoint(wall.points[0]!, start) && samePoint(wall.points[1]!, end)) ||
            (samePoint(wall.points[0]!, end) && samePoint(wall.points[1]!, start)))
      )
    if (matching) {
      sourceWallIds[index] = matching.id
      continue
    }
    const wall: Wall = {
      id: newId(),
      floorId,
      points: [start, end],
      thickness: strip.thickness,
    }
    walls.push(wall)
    sourceWallIds[index] = wall.id
  }
  const locateOpening = (item: { start?: Point2; end?: Point2; supportWallIndex?: number }) => {
    if (!validPoint(item.start) || !validPoint(item.end) ||
        !Number.isInteger(item.supportWallIndex)) return null
    const wallId = sourceWallIds[item.supportWallIndex!]
    const wall = walls.find((candidate) => candidate.id === wallId)
    if (!wall || wall.points.length !== 2) return null
    const a = wall.points[0]!, b = wall.points[1]!
    const length = Math.hypot(b.x - a.x, b.y - a.y)
    if (length < 2) return null
    const start = toCanvas(item.start), end = toCanvas(item.end)
    const center = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 }
    const tangent = { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
    const along = Math.max(0, Math.min(length,
      (center.x - a.x) * tangent.x + (center.y - a.y) * tangent.y))
    const width = Math.max(2, Math.min(length,
      Math.abs((end.x - start.x) * tangent.x + (end.y - start.y) * tangent.y)))
    return { wallId: wall.id, position: along / length, segmentIndex: 0,
      centerAlongSegment: along, width, center, tangent, start, end }
  }
  const doors: Door[] = [...(existing?.doors ?? [])]
  const windows: Window[] = [...(existing?.windows ?? [])]
  // The detector can return several openings for one gap (a door and a window, or a long
  // window spanning shorter ones). Doors are placed first; a later opening that covers 40% or
  // more of an already placed one on the same wall is dropped instead of stacked on top of it.
  const overlapsPlaced = (geometry: { wallId: string; centerAlongSegment: number; width: number }) =>
    [...doors, ...windows].some((opening) => {
      if (opening.wallId !== geometry.wallId) return false
      const center = opening.centerAlongSegment ?? 0
      const covered =
        Math.min(center + opening.width / 2, geometry.centerAlongSegment + geometry.width / 2) -
        Math.max(center - opening.width / 2, geometry.centerAlongSegment - geometry.width / 2)
      return covered >= 0.4 * Math.min(opening.width, geometry.width)
    })
  for (const item of page.doors ?? []) {
    const placement = locateOpening(item)
    if (!placement) continue
    const { center, tangent, start: _start, end: _end, ...geometry } = placement
    if (overlapsPlaced(geometry)) continue
    const hinge = item.hinge && validPoint(item.hinge) ? toCanvas(item.hinge) : null
    const swing: Door['swing'] = hinge
      ? (hinge.x - center.x) * tangent.x + (hinge.y - center.y) * tangent.y <= 0
        ? 'left' : 'right'
      : 'none'
    const leafTip = item.leafTip && validPoint(item.leafTip) ? toCanvas(item.leafTip) : null
    const direction = leafTip && swing !== 'none'
      ? resolveDoorDirectionForHinge(swing, tangent,
          getWallNormalSide(center, tangent, leafTip), null)
      : undefined
    doors.push({ id: newId(), floorId, ...geometry, swing, direction })
  }
  for (const item of page.windows) {
    const placement = locateOpening(item)
    if (!placement) continue
    const { center: _center, tangent: _tangent, start: _start, end: _end, ...geometry } = placement
    if (overlapsPlaced(geometry)) continue
    windows.push({ id: newId(), floorId, ...geometry })
  }
  const stairs: Stair[] = [...(existing?.stairs ?? [])]
  for (const item of page.stairs ?? []) {
    const stair = recognizedStairToStair(item, floorId, toCanvas, pxPerMeter, newId)
    if (stair) stairs.push(stair)
  }
  return {
    walls,
    doors,
    windows,
    stairs,
    graphicElements: existing?.graphicElements ?? [],
    masterWallThickness: existing?.masterWallThickness ?? 20,
  }
}
