import type { Box, BuildingMaskOptions, PlanInkGrid, PlanRect } from './sheetTypes'

export const DEFAULT_BUILDING_OPTIONS: BuildingMaskOptions = {
  unitsPerMeter: 100,
  threshold: 0.1,
  wallBridgeM: 1,
  roomMinAreaM2: 8,
  roomMaxAreaM2: 3000,
  roomMinSideM: 2,
  roomMinFill: 0.55,
  closeM: 4,
}

export interface MaskGeometry {
  originX: number
  originY: number
  cellSize: number
  cols: number
  rows: number
}

export interface BuildingMask {
  /** 1 where a building is, over the ink grid. */
  mask: Uint8Array
  /** Rooms found (bounding boxes), for diagnostics and tests. */
  rooms: PlanRect[]
}

export interface MaskComponents {
  /** Component index per cell, -1 outside buildings. */
  labels: Int32Array
  boxes: Box[]
}

/** Separable box dilation with running counts; cells outside the grid count as empty. O(cells). */
export function dilateMask(src: Uint8Array, cols: number, rows: number, radius: number): Uint8Array {
  if (radius <= 0) return src.slice()
  const tmp = new Uint8Array(src.length)
  const out = new Uint8Array(src.length)
  const pre = new Int32Array(Math.max(cols, rows) + 1)
  for (let r = 0; r < rows; r++) {
    const base = r * cols
    for (let c = 0; c < cols; c++) pre[c + 1] = pre[c]! + src[base + c]!
    for (let c = 0; c < cols; c++) tmp[base + c] = pre[Math.min(cols, c + radius + 1)]! - pre[Math.max(0, c - radius)]! > 0 ? 1 : 0
  }
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r < rows; r++) pre[r + 1] = pre[r]! + tmp[r * cols + c]!
    for (let r = 0; r < rows; r++) out[r * cols + c] = pre[Math.min(rows, r + radius + 1)]! - pre[Math.max(0, r - radius)]! > 0 ? 1 : 0
  }
  return out
}

/** Erosion that treats cells outside the grid as set, so buildings at the border are not eaten. */
function erodeMask(src: Uint8Array, cols: number, rows: number, radius: number): Uint8Array {
  const inv = new Uint8Array(src.length)
  for (let i = 0; i < src.length; i++) inv[i] = src[i] ? 0 : 1
  const d = dilateMask(inv, cols, rows, radius)
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1
  return d
}

/** Closing (dilate then erode) on a padded copy, so buildings near the grid border are not smeared to the edge. */
function closeMask(src: Uint8Array, cols: number, rows: number, radius: number): Uint8Array {
  if (radius <= 0) return src.slice()
  const pc = cols + 2 * radius
  const pr = rows + 2 * radius
  const padded = new Uint8Array(pc * pr)
  for (let r = 0; r < rows; r++) padded.set(src.subarray(r * cols, (r + 1) * cols), (r + radius) * pc + radius)
  const closed = erodeMask(dilateMask(padded, pc, pr, radius), pc, pr, radius)
  const out = new Uint8Array(src.length)
  for (let r = 0; r < rows; r++) out.set(closed.subarray((r + radius) * pc + radius, (r + radius) * pc + radius + cols), r * cols)
  return out
}

/**
 * Finds buildings as enclosed rooms. Site lines, roads and hatching connect everything, so line
 * density or connected ink cannot tell a building from a site; rooms can: a building is a set of
 * small compact enclosed free spaces. Walls are thickened (door gaps close), free-space components
 * that do not touch the grid edge and look like rooms (area, compactness, width) are kept, and
 * rooms within a few metres of each other are closed into one building mask.
 */
export function detectBuildingMask(ink: PlanInkGrid, options?: Partial<BuildingMaskOptions>): BuildingMask {
  const o = { ...DEFAULT_BUILDING_OPTIONS, ...options }
  const { cols, rows, cellSize: cs, values } = ink
  const n = cols * rows
  const cellM = cs / o.unitsPerMeter
  const cellM2 = cellM * cellM
  const radius = (m: number) => Math.max(0, Math.round(m / cellM))
  const wallSrc = new Uint8Array(n)
  for (let i = 0; i < n; i++) wallSrc[i] = (values[i] ?? 0) > o.threshold ? 1 : 0
  const wall = dilateMask(wallSrc, cols, rows, radius(o.wallBridgeM))

  const seen = new Uint8Array(n)
  const queue = new Int32Array(n)
  const roomCells = new Uint8Array(n)
  const rooms: PlanRect[] = []
  for (let start = 0; start < n; start++) {
    if (wall[start] || seen[start]) continue
    let head = 0
    let tail = 0
    queue[tail++] = start
    seen[start] = 1
    let c0 = cols
    let r0 = rows
    let c1 = -1
    let r1 = -1
    let edge = false
    const visit = (m: number) => {
      if (!wall[m] && !seen[m]) {
        seen[m] = 1
        queue[tail++] = m
      }
    }
    while (head < tail) {
      const idx = queue[head++]!
      const c = idx % cols
      const r = (idx - c) / cols
      if (c < c0) c0 = c
      if (c > c1) c1 = c
      if (r < r0) r0 = r
      if (r > r1) r1 = r
      if (c === 0 || r === 0 || c === cols - 1 || r === rows - 1) edge = true
      if (c > 0) visit(idx - 1)
      if (c < cols - 1) visit(idx + 1)
      if (r > 0) visit(idx - cols)
      if (r < rows - 1) visit(idx + cols)
    }
    if (edge) continue
    const w = c1 - c0 + 1
    const h = r1 - r0 + 1
    const area = tail * cellM2
    if (area < o.roomMinAreaM2 || area > o.roomMaxAreaM2 || tail / (w * h) < o.roomMinFill || Math.min(w, h) * cellM < o.roomMinSideM) continue
    for (let k = 0; k < tail; k++) roomCells[queue[k]!] = 1
    rooms.push({ x: ink.originX + c0 * cs, y: ink.originY + r0 * cs, width: w * cs, height: h * cs })
  }
  const close = radius(o.closeM)
  const mask = closeMask(roomCells, cols, rows, close)
  return { mask, rooms }
}

/** Fills the cells overlapped by `rect` (plan units). */
export function paintRect(mask: Uint8Array, g: MaskGeometry, rect: Box) {
  const c0 = Math.max(0, Math.floor((rect.x0 - g.originX) / g.cellSize))
  const c1 = Math.min(g.cols, Math.ceil((rect.x1 - g.originX) / g.cellSize))
  const r0 = Math.max(0, Math.floor((rect.y0 - g.originY) / g.cellSize))
  const r1 = Math.min(g.rows, Math.ceil((rect.y1 - g.originY) / g.cellSize))
  for (let r = r0; r < r1; r++) for (let c = c0; c < c1; c++) mask[r * g.cols + c] = 1
}

/** 4-connected components of a mask with their bounding boxes in plan units. O(cells). */
export function labelMask(mask: Uint8Array, g: MaskGeometry): MaskComponents {
  const { cols, rows, cellSize: cs } = g
  const labels = new Int32Array(mask.length).fill(-1)
  const stack = new Int32Array(mask.length)
  const boxes: Box[] = []
  for (let start = 0; start < mask.length; start++) {
    if (!mask[start] || labels[start]! >= 0) continue
    const id = boxes.length
    let top = 0
    stack[top++] = start
    labels[start] = id
    let c0 = cols
    let r0 = rows
    let c1 = -1
    let r1 = -1
    const push = (m: number) => {
      if (mask[m] && labels[m]! < 0) {
        labels[m] = id
        stack[top++] = m
      }
    }
    while (top > 0) {
      const idx = stack[--top]!
      const c = idx % cols
      const r = (idx - c) / cols
      if (c < c0) c0 = c
      if (c > c1) c1 = c
      if (r < r0) r0 = r
      if (r > r1) r1 = r
      if (c > 0) push(idx - 1)
      if (c < cols - 1) push(idx + 1)
      if (r > 0) push(idx - cols)
      if (r < rows - 1) push(idx + cols)
    }
    boxes.push({ x0: g.originX + c0 * cs, y0: g.originY + r0 * cs, x1: g.originX + (c1 + 1) * cs, y1: g.originY + (r1 + 1) * cs })
  }
  return { labels, boxes }
}

/**
 * Connected ink (walls bridged by wallBridgeM) that is small enough to be a single building, as
 * filled bounding boxes. Catches houses whose rooms are open to the outside and so are not rooms.
 * A site-wide blob of lines, roads and hatching is larger than `hard` and is left out.
 */
export function inkComponentBoxes(ink: PlanInkGrid, options: Partial<BuildingMaskOptions> | undefined, hard: { w: number; h: number }): Box[] {
  const o = { ...DEFAULT_BUILDING_OPTIONS, ...options }
  const { cols, rows, cellSize: cs, values } = ink
  const src = new Uint8Array(cols * rows)
  for (let i = 0; i < src.length; i++) src[i] = (values[i] ?? 0) > o.threshold ? 1 : 0
  const r = Math.max(0, Math.round(o.wallBridgeM / (cs / o.unitsPerMeter)))
  const { labels, boxes } = labelMask(dilateMask(src, cols, rows, r), ink)
  // Box around the real ink of each component, not around its dilation.
  const ext = boxes.map(() => ({ c0: cols, r0: rows, c1: -1, r1: -1 }))
  for (let i = 0; i < src.length; i++) {
    if (!src[i]) continue
    const e = ext[labels[i]!]!
    const c = i % cols
    const row = (i - c) / cols
    if (c < e.c0) e.c0 = c
    if (c > e.c1) e.c1 = c
    if (row < e.r0) e.r0 = row
    if (row > e.r1) e.r1 = row
  }
  const out: Box[] = []
  for (const e of ext) {
    if (e.c1 < 0) continue
    const box = { x0: ink.originX + e.c0 * cs, y0: ink.originY + e.r0 * cs, x1: ink.originX + (e.c1 + 1) * cs, y1: ink.originY + (e.r1 + 1) * cs }
    const w = box.x1 - box.x0
    const h = box.y1 - box.y0
    const fits = (w <= hard.w && h <= hard.h) || (w <= hard.h && h <= hard.w)
    if (fits && Math.min(w, h) >= o.roomMinSideM * o.unitsPerMeter) out.push(box)
  }
  return out
}
