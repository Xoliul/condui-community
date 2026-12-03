/**
 * Real ink of a one-wire export scene (export only).
 *
 * Compact packing needs to know where the schematic is actually painted, not a padded
 * guess: each visible wire segment, outline, circle and text becomes one rectangle in
 * scene coordinates. Hit areas (transparent paint) are not ink. The supply feed label is
 * returned apart because export may put it on two lines; circuit notes are not in the
 * scene at all (export redraws them), and symbol artwork is added from the layout.
 */

import Konva from 'konva'
import { SUPPLY_FEED_LABEL_NODE_NAME } from './eendraadFeedLabel'
import type { PaintRect } from './eendraadPaintRegions'

export interface SceneInk {
  rects: PaintRect[]
  /** Painted extent of the single-line supply feed label, when the scene has one. */
  feedLabel: PaintRect | null
}

function isPainted(color: unknown): boolean {
  if (color == null || color === '') return false
  if (typeof color !== 'string') return true
  const value = color.trim().toLowerCase()
  if (value === 'transparent' || value === 'none') return false
  const rgba = /^rgba\(\s*[^,]+,\s*[^,]+,\s*[^,]+,\s*([\d.]+)\s*\)$/.exec(value)
  return !(rgba && Number(rgba[1]) === 0)
}

function boxOf(node: Konva.Node, root: Konva.Container): PaintRect {
  const { x, y, width, height } = node.getClientRect({ relativeTo: root, skipShadow: true })
  return { x, y, width, height }
}

function lineSegmentRects(line: Konva.Line, root: Konva.Container): PaintRect[] {
  const points = line.points()
  if (points.length < 4) return []
  const toRoot = root.getAbsoluteTransform().copy().invert().multiply(line.getAbsoluteTransform())
  const pad = Math.max(line.strokeWidth(), 0) / 2
  const mapped: Array<{ x: number; y: number }> = []
  for (let index = 0; index + 1 < points.length; index += 2) {
    mapped.push(toRoot.point({ x: points[index]!, y: points[index + 1]! }))
  }
  if (line.closed()) mapped.push(mapped[0]!)
  const rects: PaintRect[] = []
  for (let index = 0; index + 1 < mapped.length; index++) {
    const from = mapped[index]!
    const to = mapped[index + 1]!
    rects.push({
      x: Math.min(from.x, to.x) - pad,
      y: Math.min(from.y, to.y) - pad,
      width: Math.abs(to.x - from.x) + 2 * pad,
      height: Math.abs(to.y - from.y) + 2 * pad,
    })
  }
  return rects
}

/** Text box of the glyphs: an explicit box width leaves room that is not painted. */
function textInk(text: Konva.Text, root: Konva.Container): PaintRect {
  const box = boxOf(text, root)
  if (text.getAbsoluteRotation() !== 0 || text.align() === 'left') return box
  const inkWidth = Math.min(box.width, text.getTextWidth())
  const spare = box.width - inkWidth
  return { ...box, x: box.x + (text.align() === 'right' ? spare : spare / 2), width: inkWidth }
}

export function collectSceneInk(root: Konva.Container): SceneInk {
  const rects: PaintRect[] = []
  let feedLabel: PaintRect | null = null

  const visit = (node: Konva.Node) => {
    if (!node.isVisible() || node.opacity() <= 0) return
    if (node instanceof Konva.Container) {
      for (const child of node.getChildren()) visit(child)
      return
    }
    if (node instanceof Konva.Text) {
      if (!node.text().trim() || !isPainted(node.fill())) return
      const ink = textInk(node, root)
      if (node.hasName(SUPPLY_FEED_LABEL_NODE_NAME)) feedLabel = ink
      else rects.push(ink)
      return
    }
    if (node instanceof Konva.Image) {
      rects.push(boxOf(node, root))
      return
    }
    const stroked = isPainted(node.getAttr('stroke')) && (node.getAttr('strokeWidth') ?? 1) > 0
    if (node instanceof Konva.Arrow) {
      if (stroked) rects.push(boxOf(node, root))
      return
    }
    if (node instanceof Konva.Line) {
      if (node.closed() && isPainted(node.fill())) rects.push(boxOf(node, root))
      else if (stroked) rects.push(...lineSegmentRects(node, root))
      return
    }
    if (stroked || isPainted(node.getAttr('fill'))) rects.push(boxOf(node, root))
  }
  visit(root)
  return { rects, feedLabel }
}
