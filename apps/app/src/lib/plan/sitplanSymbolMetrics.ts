import { clamp } from '@/lib/geometry'
import type { Floor, PlanGraphicElement, Wall } from '@/types/schema'
import { isPositiveFinite, resolveFloorPxPerMeter } from '@/lib/plan/planScale'
import {
  DEFAULT_SYMBOL_SIZE_CM,
  MAX_SYMBOL_SIZE_CM,
  MIN_SYMBOL_SIZE_CM,
  PLAN_LABEL_FONT_SIZE_AT_FALLBACK,
  PLAN_SYMBOL_FALLBACK_PX,
} from '@/constants/planConstants'

export const SITPLAN_LABEL_LEGIBILITY_MULTIPLIER = 1.2

/** Plans up to 8 m on their longest side (64 m2 as a square) keep the base symbol size (the old 20 cm default). */
export const SITPLAN_AUTO_SIZE_START_AREA_M2 = 64
/** The automatic size grows with the square root of the longest side, up to this multiple of the base (36 cm). */
export const SITPLAN_AUTO_SIZE_MAX_FACTOR = 1.8
/** A drawing up to this long (m) counts as one site, so cars, sheds and containers size the symbols too. */
const SITPLAN_SITE_MAX_SIDE_M = 60
/** The image page around a building is larger than the building itself. */
const IMAGE_EXTENT_BUILDING_SHARE = 0.5

/** What the automatic size needs from a floor; satisfied by the legacy floor and the store floor. */
export type SitplanSizeFloor = {
  sitplanSymbolSizeCm?: number
  sitplanSymbolScale?: number
  scale?: Floor['scale'] | null
  floorPlan?: { walls?: readonly Wall[] | null; graphicElements?: readonly PlanGraphicElement[] | null } | null
  planImportAsset?: { width?: number; height?: number } | null
  planScaleNeedsCalibration?: boolean
}

/** Estimate the calibrated wall-bound extent. This is a plan-size heuristic, not room area. */
export function estimateSitplanWallBoundsAreaM2(
  walls: readonly Wall[] | null | undefined,
  pxPerMeter: number | null | undefined,
): number | null {
  if (!walls?.length || !isPositiveFinite(pxPerMeter)) return null

  let minX = Number.POSITIVE_INFINITY
  let minY = Number.POSITIVE_INFINITY
  let maxX = Number.NEGATIVE_INFINITY
  let maxY = Number.NEGATIVE_INFINITY
  let pointCount = 0
  for (const wall of walls) {
    for (const point of wall.points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
      minX = Math.min(minX, point.x)
      minY = Math.min(minY, point.y)
      maxX = Math.max(maxX, point.x)
      maxY = Math.max(maxY, point.y)
      pointCount++
    }
  }
  if (pointCount < 2) return null

  const widthM = (maxX - minX) / pxPerMeter
  const heightM = (maxY - minY) / pxPerMeter
  const areaM2 = widthM * heightM
  return Number.isFinite(areaM2) && areaM2 > 0 ? areaM2 : null
}

/** Walls closer than this (metres) belong to the same building. */
const BUILDING_WALL_JOIN_M = 0.5

const buildingAreaCache = new WeakMap<readonly Wall[], Map<number, number | null>>()

/**
 * Extent (longest side squared, in m2) of the largest group of connected walls: the biggest building.
 * A campus of separate buildings therefore sizes to one building, not to the site.
 */
export function estimateSitplanLargestBuildingAreaM2(
  walls: readonly Wall[] | null | undefined,
  pxPerMeter: number | null | undefined,
): number | null {
  if (!walls?.length || !isPositiveFinite(pxPerMeter)) return null
  let byScale = buildingAreaCache.get(walls)
  if (!byScale) buildingAreaCache.set(walls, (byScale = new Map()))
  if (byScale.has(pxPerMeter)) return byScale.get(pxPerMeter) ?? null

  const join = BUILDING_WALL_JOIN_M * pxPerMeter
  const step = join / 2
  const parent = walls.map((_, index) => index)
  const find = (i: number): number => {
    while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]! }
    return i
  }
  const union = (a: number, b: number) => { parent[find(a)] = find(b) }
  const cells = new Map<string, Array<{ wall: number; x: number; y: number }>>()
  const key = (cx: number, cy: number) => `${cx},${cy}`
  const probe = (wall: number, x: number, y: number, insert: boolean) => {
    const cx = Math.floor(x / join)
    const cy = Math.floor(y / join)
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const other of cells.get(key(cx + dx, cy + dy)) ?? []) {
          if (Math.hypot(other.x - x, other.y - y) <= join) union(wall, other.wall)
        }
      }
    }
    if (!insert) return
    const cell = key(cx, cy)
    const list = cells.get(cell)
    if (list) list.push({ wall, x, y })
    else cells.set(cell, [{ wall, x, y }])
  }
  walls.forEach((wall, index) => {
    const points = wall.points.filter((point) => Number.isFinite(point.x) && Number.isFinite(point.y))
    for (let i = 0; i < points.length; i++) {
      const a = points[i]!
      probe(index, a.x, a.y, true)
      const b = points[i + 1]
      if (!b) continue
      const length = Math.hypot(b.x - a.x, b.y - a.y)
      const samples = Math.min(Math.floor(length / step), 400)
      for (let k = 1; k <= samples; k++) {
        probe(index, a.x + ((b.x - a.x) * k) / (samples + 1), a.y + ((b.y - a.y) * k) / (samples + 1), true)
      }
    }
  })

  const bounds = new Map<number, { minX: number; minY: number; maxX: number; maxY: number }>()
  walls.forEach((wall, index) => {
    const root = find(index)
    const box = bounds.get(root) ?? { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity }
    for (const point of wall.points) {
      if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) continue
      box.minX = Math.min(box.minX, point.x); box.maxX = Math.max(box.maxX, point.x)
      box.minY = Math.min(box.minY, point.y); box.maxY = Math.max(box.maxY, point.y)
    }
    bounds.set(root, box)
  })
  let best: number | null = null
  for (const box of bounds.values()) {
    // Longest side squared, not the box area: a long thin house needs the same symbols as a square one.
    const side = Math.max(box.maxX - box.minX, box.maxY - box.minY) / pxPerMeter
    const area = side * side
    if (Number.isFinite(area) && area > 0 && (best == null || area > best)) best = area
  }
  byScale.set(pxPerMeter, best)
  return best
}

/**
 * Longest side squared (m2) of everything drawn: walls plus placed drawings (cars, sheds, containers).
 * Null when it spans more than a site (a campus), which sizes to its largest building instead.
 */
export function estimateSitplanSiteAreaM2(
  plan: { walls?: readonly Wall[] | null; graphicElements?: readonly PlanGraphicElement[] | null } | null | undefined,
  pxPerMeter: number | null | undefined,
): number | null {
  if (!plan || !isPositiveFinite(pxPerMeter)) return null
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
  const grow = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return
    minX = Math.min(minX, x); maxX = Math.max(maxX, x)
    minY = Math.min(minY, y); maxY = Math.max(maxY, y)
  }
  for (const wall of plan.walls ?? []) for (const p of wall.points) grow(p.x, p.y)
  for (const g of plan.graphicElements ?? []) {
    const half = Math.hypot(g.width, g.height) / 2
    if (!Number.isFinite(half)) continue
    grow(g.pos.x - half, g.pos.y - half)
    grow(g.pos.x + half, g.pos.y + half)
  }
  if (!Number.isFinite(minX)) return null
  const side = Math.max(maxX - minX, maxY - minY) / pxPerMeter
  return side > 0 && side <= SITPLAN_SITE_MAX_SIDE_M ? side * side : null
}

/** Calibrated extent of a floor: its largest building, else the drawn plan image. Null when unknown. */
export function estimateSitplanFloorExtentAreaM2(floor: SitplanSizeFloor | null | undefined): number | null {
  const pxPerMeter = resolveFloorPxPerMeter(floor)
  if (!isPositiveFinite(pxPerMeter)) return null
  const fromWalls = estimateSitplanLargestBuildingAreaM2(floor?.floorPlan?.walls, pxPerMeter)
  const fromSite = estimateSitplanSiteAreaM2(floor?.floorPlan, pxPerMeter)
  if (fromWalls != null || fromSite != null) return Math.max(fromWalls ?? 0, fromSite ?? 0)
  const width = floor?.planImportAsset?.width
  const height = floor?.planImportAsset?.height
  if (!isPositiveFinite(width) || !isPositiveFinite(height)) return null
  const side = Math.max(width, height) / pxPerMeter
  return side * side * IMAGE_EXTENT_BUILDING_SHARE
}

/** Symbol size (cm) a floor gets without any user adjustment: bigger plans get bigger symbols. */
export function getSitplanAutoSymbolSizeCm(floor: SitplanSizeFloor | null | undefined): number {
  const areaM2 = estimateSitplanFloorExtentAreaM2(floor)
  if (areaM2 == null) return DEFAULT_SYMBOL_SIZE_CM
  const factor = clamp(Math.pow(areaM2 / SITPLAN_AUTO_SIZE_START_AREA_M2, 0.25), 1, SITPLAN_AUTO_SIZE_MAX_FACTOR)
  return DEFAULT_SYMBOL_SIZE_CM * factor
}

/**
 * Effective symbol size (cm). A floor's `sitplanSymbolScale` adjusts the automatic size; a legacy
 * absolute `sitplanSymbolSizeCm` other than the old 20 cm default is kept as a deliberate override.
 */
export function resolveSitplanSymbolSizeCm(floor: SitplanSizeFloor | null | undefined): number {
  const auto = getSitplanAutoSymbolSizeCm(floor)
  const scale = floor?.sitplanSymbolScale
  const legacyCm = floor?.sitplanSymbolSizeCm
  const cm = isPositiveFinite(scale)
    ? auto * scale
    : isPositiveFinite(legacyCm) && legacyCm !== DEFAULT_SYMBOL_SIZE_CM ? legacyCm : auto
  return clamp(cm, MIN_SYMBOL_SIZE_CM, MAX_SYMBOL_SIZE_CM)
}

/** The user-facing adjustment: effective size relative to the automatic size (1 = automatic). */
export function resolveSitplanSymbolScale(floor: SitplanSizeFloor | null | undefined): number {
  return resolveSitplanSymbolSizeCm(floor) / getSitplanAutoSymbolSizeCm(floor)
}

/** Label scale factor vs symbol size (shared with plan canvas rendering). */
export function getSitplanLabelScaleFactor(symbolSizeCm: number): number {
  const cm = clamp(symbolSizeCm, MIN_SYMBOL_SIZE_CM, MAX_SYMBOL_SIZE_CM)
  if (cm <= DEFAULT_SYMBOL_SIZE_CM) {
    return 0.7 + (1.3 - 0.7) * (cm - MIN_SYMBOL_SIZE_CM) / (DEFAULT_SYMBOL_SIZE_CM - MIN_SYMBOL_SIZE_CM)
  }
  // 1.3 at 20 cm, easing to 1.2 at 36 cm: the symbols already grow, so the text must grow less than they do.
  return 1.3 - 0.1 * (cm - DEFAULT_SYMBOL_SIZE_CM) / 16
}

export function sitplanLabelOffsetBelowSymbolCm(symbolSizeCm: number): number {
  return symbolSizeCm * 4
}

export function sitplanLabelFontSizePx(
  symbolSizePx: number,
  symbolSizeCm: number,
): number {
  return (
    PLAN_LABEL_FONT_SIZE_AT_FALLBACK *
    (symbolSizePx / PLAN_SYMBOL_FALLBACK_PX) *
    getSitplanLabelScaleFactor(symbolSizeCm) *
    SITPLAN_LABEL_LEGIBILITY_MULTIPLIER
  )
}
