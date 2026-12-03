/** Circuit-note text overlays of the one-wire PDF: one per visual line, rotated for vertical notes. */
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
import type { ExportTextOverlay } from './eendraadLabelOverlay'
import { getExportFontFamily } from './fontPostProcessor'

const NOTES_FONT_SIZE = 10

interface CircuitNoteLinePlacement {
  text: string
  x: number
  y: number
  width: number
  rotationDeg: number
}

function getCircuitNoteLinePlacements(params: {
  text: string
  x: number
  y: number
  orientation: 'horizontal' | 'vertical'
  fontFamily: string
}): CircuitNoteLinePlacement[] {
  const text = normalizeCircuitNotesText(params.text)
  const wrappingWidth = estimateCircuitNotesWidth(
    text,
    params.fontFamily,
    CIRCUIT_NOTES_FONT_SIZE
  )
  const lines = getCircuitNotesVisualLines(
    text,
    params.fontFamily,
    CIRCUIT_NOTES_FONT_SIZE,
    wrappingWidth
  )
  const renderedWidth = estimateCircuitNotesRenderedWidth(
    text,
    params.fontFamily,
    CIRCUIT_NOTES_FONT_SIZE
  )
  const blockHeight = lines.length * CIRCUIT_NOTES_LINE_HEIGHT
  const isVertical = params.orientation === 'vertical'
  const groupX = params.x + (isVertical ? CIRCUIT_NOTES_VERTICAL_X_NUDGE : 0)
  const groupY = isVertical ? params.y - renderedWidth / 2 : params.y
  const textTop = isVertical
    ? -blockHeight / 2
    : -blockHeight + CIRCUIT_NOTES_LINE_HEIGHT / 2

  return lines.map((line, index) => {
    const width = measureCircuitNotesLineWidth(
      line,
      params.fontFamily,
      CIRCUIT_NOTES_FONT_SIZE
    )
    const localCenterY =
      textTop + index * CIRCUIT_NOTES_LINE_HEIGHT + CIRCUIT_NOTES_FONT_SIZE / 2
    return isVertical
      ? {
          text: line,
          x: groupX + localCenterY,
          y: groupY + width / 2,
          width,
          rotationDeg: -90,
        }
      : {
          text: line,
          x: groupX - width / 2,
          y: groupY + localCenterY,
          width,
          rotationDeg: 0,
        }
  })
}
/** The text overlays of one circuit note, one per visual line (the same lines the canvas draws). */
export function buildCircuitNoteOverlays(params: {
  circuitId: string
  text: string
  x: number
  y: number
  orientation: 'horizontal' | 'vertical'
  fontFamily: string
  color: string
  notesVisible?: boolean
}): ExportTextOverlay[] {
  return getCircuitNoteLinePlacements({
    text: params.text,
    x: params.x,
    y: params.y,
    orientation: params.orientation,
    fontFamily: params.fontFamily,
  }).map((placement, index) => ({
    id: `circuit-notes-${params.circuitId}-${index}`,
    kind: 'circuit-note',
    circuitId: params.circuitId,
    text: placement.text,
    x: placement.x,
    y: placement.y,
    fontSize: NOTES_FONT_SIZE,
    fontStyle: 'italic',
    color: params.color,
    align: 'left',
    rotationDeg: placement.rotationDeg,
    estimatedWidthPx: placement.width,
    estimatedHeightPx: CIRCUIT_NOTES_FONT_SIZE,
    notesVisible: params.notesVisible,
  }))
}

/**
 * Put circuit notes where one page's packing placed them (export-only; the layout is
 * untouched). A placement may move a note to another column and wrap its text, so the
 * note's overlay lines are rebuilt from the new anchor and text.
 */
export function applyNotePlacementsToOverlays(
  overlays: ExportTextOverlay[],
  placements: ReadonlyArray<{ circuitId: string; x: number; y: number; text: string }> | undefined,
): ExportTextOverlay[] {
  if (!placements?.length) return overlays
  const placementByCircuit = new Map(placements.map((placement) => [placement.circuitId, placement]))
  const fontFamily = getExportFontFamily()
  const result: ExportTextOverlay[] = []
  const rebuilt = new Set<string>()
  for (const overlay of overlays) {
    const placement = overlay.kind === 'circuit-note' && overlay.circuitId
      ? placementByCircuit.get(overlay.circuitId)
      : undefined
    if (!placement) {
      result.push(overlay)
      continue
    }
    // The whole note is rebuilt once, in the colour of its first original line.
    if (rebuilt.has(placement.circuitId)) continue
    rebuilt.add(placement.circuitId)
    result.push(
      ...buildCircuitNoteOverlays({
        circuitId: placement.circuitId,
        text: placement.text,
        x: placement.x,
        y: placement.y,
        orientation: 'vertical',
        fontFamily,
        color: overlay.color ?? '#000000',
        notesVisible: overlay.notesVisible,
      })
    )
  }
  return result
}
