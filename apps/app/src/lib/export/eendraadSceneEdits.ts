/**
 * Export-only edits of a cloned one-wire scene: a circuit note placed differently on one
 * page, and the supply feed label on two lines. Raster pages draw these Konva nodes; vector
 * pages draw the same notes as text overlays (`eendraadNoteOverlays`).
 */
import Konva from 'konva'
import {
  CIRCUIT_NOTES_FONT_SIZE,
  CIRCUIT_NOTES_LINE_HEIGHT,
  CIRCUIT_NOTES_VERTICAL_X_NUDGE,
  estimateCircuitNotesRenderedWidth,
  estimateCircuitNotesWidth,
  getCircuitNotesVisualLines,
  measureCircuitNotesLineWidth,
  normalizeCircuitNotesText,
} from '@/lib/layout/circuitNoteMetrics'
import { SUPPLY_FEED_LABEL_NODE_NAME } from './slicing/eendraadFeedLabel'
import type { EendraadNotePlacement } from './types'

/** Rebuild one vertical note the way `CircuitNotesLabel` draws it, at a new anchor and with new text. */
export function applyNotePlacementToScene(root: Konva.Container, placement: EendraadNotePlacement): void {
  const noteGroup = root.findOne(`#circuit-notes-${placement.circuitId}`)
  if (!(noteGroup instanceof Konva.Group)) return
  const inner = noteGroup.getChildren()[0]
  if (!(inner instanceof Konva.Group)) return
  const template = inner.findOne('Text')
  if (!(template instanceof Konva.Text)) return

  const fontFamily = template.fontFamily()
  const text = normalizeCircuitNotesText(placement.text)
  const lines = getCircuitNotesVisualLines(
    text,
    fontFamily,
    CIRCUIT_NOTES_FONT_SIZE,
    estimateCircuitNotesWidth(text, fontFamily, CIRCUIT_NOTES_FONT_SIZE),
  )
  const blockHeight = lines.length * CIRCUIT_NOTES_LINE_HEIGHT
  const renderedWidth = estimateCircuitNotesRenderedWidth(text, fontFamily, CIRCUIT_NOTES_FONT_SIZE)
  const fill = template.fill()
  inner.position({
    x: placement.x + CIRCUIT_NOTES_VERTICAL_X_NUDGE,
    y: placement.y - renderedWidth / 2,
  })
  inner.destroyChildren()
  lines.forEach((line, index) => {
    const lineWidth = measureCircuitNotesLineWidth(line, fontFamily, CIRCUIT_NOTES_FONT_SIZE)
    inner.add(
      new Konva.Text({
        x: -lineWidth / 2,
        y: -blockHeight / 2 + index * CIRCUIT_NOTES_LINE_HEIGHT,
        width: lineWidth,
        text: line,
        fontSize: CIRCUIT_NOTES_FONT_SIZE,
        fontFamily,
        fontStyle: 'italic',
        fill,
        align: 'left',
        wrap: 'none',
        listening: false,
      }),
    )
  })
}

/**
 * Put the feed label on two lines, right aligned at the same place; the pair stays centred
 * on the line the single-line label sat on.
 */
export function applyFeedLabelLinesToScene(root: Konva.Container, lines: readonly [string, string]): void {
  for (const node of root.find(`.${SUPPLY_FEED_LABEL_NODE_NAME}`)) {
    if (!(node instanceof Konva.Text)) continue
    const lineHeight = node.fontSize() * node.lineHeight()
    node.y(node.y() - lineHeight / 2)
    node.text(`${lines[0]}\n${lines[1]}`)
  }
}
