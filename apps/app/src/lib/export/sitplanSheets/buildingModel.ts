import { detectBuildingMask, inkComponentBoxes, labelMask, paintRect, type MaskGeometry } from './buildingMask'
import { createInkProfile, type InkProfile } from './inkProfile'
import type { Box, BuildingMaskOptions, PlanInkGrid, PlanRect } from './sheetTypes'

export interface BuildingModel {
  /** Row/column sums over the building mask: metres of a cut line inside buildings. */
  profile: InkProfile | null
  /** Bounding box per building component. */
  boxes: Box[]
  /** Component index at a plan point, -1 outside buildings. */
  labelAt: (x: number, y: number) => number
  /** Component each symbol belongs to (inside, or attached within the attach distance), else -1. */
  symbolComp: Int32Array
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v)

/**
 * Builds the building mask from the ink (room detection) plus any caller-supplied rectangles,
 * then ties symbols that sit just outside a building (facade lights, garden sockets) to it by
 * painting the gap, so no cut can later separate them from their building.
 */
export function buildBuildingModel(
  ink: PlanInkGrid | undefined,
  blocks: PlanRect[],
  symbols: Box[],
  area: Box,
  attach: number,
  options: Partial<BuildingMaskOptions>,
  hard: { w: number; h: number },
): BuildingModel {
  const empty: BuildingModel = { profile: null, boxes: [], labelAt: () => -1, symbolComp: new Int32Array(symbols.length).fill(-1) }
  let geom: MaskGeometry
  let mask: Uint8Array
  if (ink && ink.cols > 0 && ink.rows > 0 && ink.cellSize > 0) {
    geom = ink
    mask = detectBuildingMask(ink, options).mask
    // Drawn-wall houses whose rooms are open to the outside: connected ink small enough to be one building.
    for (const box of inkComponentBoxes(ink, options, hard)) paintRect(mask, geom, box)
  } else if (blocks.length) {
    const upm = options.unitsPerMeter ?? 100
    const cellSize = Math.max(upm / 2, Math.max(area.x1 - area.x0, area.y1 - area.y0) / 2000)
    geom = { originX: area.x0, originY: area.y0, cellSize, cols: Math.ceil((area.x1 - area.x0) / cellSize) + 1, rows: Math.ceil((area.y1 - area.y0) / cellSize) + 1 }
    mask = new Uint8Array(geom.cols * geom.rows)
  } else return empty
  for (const b of blocks) paintRect(mask, geom, { x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height })

  let comps = labelMask(mask, geom)
  const cellAt = (x: number, y: number) => {
    const c = Math.floor((x - geom.originX) / geom.cellSize)
    const r = Math.floor((y - geom.originY) / geom.cellSize)
    return c < 0 || r < 0 || c >= geom.cols || r >= geom.rows ? -1 : r * geom.cols + c
  }
  if (!comps.boxes.length) return empty

  let painted = false
  for (const s of symbols) {
    const cx = (s.x0 + s.x1) / 2
    const cy = (s.y0 + s.y1) / 2
    const cell = cellAt(cx, cy)
    if (cell < 0 || comps.labels[cell]! >= 0) continue
    let best: Box | null = null
    let bestGap = Infinity
    for (const b of comps.boxes) {
      const gap = Math.max(b.x0 - s.x1, s.x0 - b.x1, b.y0 - s.y1, s.y0 - b.y1, 0)
      if (gap < bestGap) {
        bestGap = gap
        best = b
      }
    }
    if (!best || bestGap > attach) continue
    const px = clamp(cx, best.x0, best.x1)
    const py = clamp(cy, best.y0, best.y1)
    paintRect(mask, geom, { x0: Math.min(s.x0, px), y0: Math.min(s.y0, py), x1: Math.max(s.x1, px), y1: Math.max(s.y1, py) })
    painted = true
  }
  if (painted) comps = labelMask(mask, geom)

  const symbolComp = new Int32Array(symbols.length)
  symbols.forEach((s, i) => {
    const cell = cellAt((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2)
    symbolComp[i] = cell < 0 ? -1 : comps.labels[cell]!
  })
  const profile = createInkProfile({ originX: geom.originX, originY: geom.originY, cellSize: geom.cellSize, cols: geom.cols, rows: geom.rows, values: mask })
  const { labels } = comps
  return {
    profile,
    boxes: comps.boxes,
    labelAt: (x, y) => {
      const cell = cellAt(x, y)
      return cell < 0 ? -1 : labels[cell]!
    },
    symbolComp,
  }
}
