/**
 * Alternative placements of a vertical circuit note for export packing.
 *
 * A note that would run into the title or off the top of the sheet can be wrapped
 * into a wider, shorter block (plain word wrap at any space, balanced over 1 line up to one word per line
 * lines) or put over another column of its own circuit. Pure text/geometry helpers;
 * the packing search decides which candidate fits.
 */

import {
  CIRCUIT_NOTES_LINE_HEIGHT,
  CIRCUIT_NOTES_MAX_WIDTH,
  CIRCUIT_NOTES_PAINT_PADDING,
  getCircuitNotesPaintBounds,
  getCircuitNotesVisualLines,
  measureCircuitNotesLineWidth,
  normalizeCircuitNotesText,
} from '@/lib/layout/circuitNoteMetrics'
import type { PaintRect } from './eendraadPaintRegions'

/** Most lines a wrapped note is split into, however wide its circuit is. */
const MAX_WRAP_LINES = 12
/** A break before this token is avoided so "+" stays at the end of a line. */
const NO_LINE_START = '+'
const FORBIDDEN_BREAK_COST = 1e9

export interface NoteTextVariant {
  /** Text with explicit line breaks, as the canvas and the PDF overlay render it. */
  text: string
  lineCount: number
}

/**
 * Split words into exactly `lineCount` lines, minimising the widest line and then the
 * spread of the others. Returns null when `lineCount` words cannot fill that many lines
 * or every split starts a line with a lone "+".
 */
function wrapWordsBalanced(words: string[], lineCount: number): string[] | null {
  const count = words.length
  if (lineCount < 1 || lineCount > count) return null
  const widthCache = new Map<string, number>()
  const rangeWidth = (from: number, to: number) => {
    const key = `${from}:${to}`
    let width = widthCache.get(key)
    if (width == null) {
      width = measureCircuitNotesLineWidth(words.slice(from, to).join(' '))
      widthCache.set(key, width)
    }
    return width
  }
  // best[k][i]: cheapest way to put the first i words on k lines, as [widest, sum of squares].
  const best: Array<Array<{ widest: number; squares: number; from: number } | null>> =
    Array.from({ length: lineCount + 1 }, () => Array<{ widest: number; squares: number; from: number } | null>(count + 1).fill(null))
  best[0]![0] = { widest: 0, squares: 0, from: -1 }
  for (let lines = 1; lines <= lineCount; lines++) {
    for (let end = lines; end <= count; end++) {
      for (let from = lines - 1; from < end; from++) {
        const previous = best[lines - 1]![from]
        if (!previous) continue
        const startPenalty = words[from] === NO_LINE_START && from > 0 ? FORBIDDEN_BREAK_COST : 0
        const width = rangeWidth(from, end)
        const widest = Math.max(previous.widest, width + startPenalty)
        const squares = previous.squares + width * width
        const current = best[lines]![end]
        if (!current || widest < current.widest - 1e-9 || (Math.abs(widest - current.widest) <= 1e-9 && squares < current.squares)) {
          best[lines]![end] = { widest, squares, from }
        }
      }
    }
  }
  const final = best[lineCount]![count]
  if (!final || final.widest >= FORBIDDEN_BREAK_COST) return null
  const lines: string[] = []
  let end = count
  for (let lines_ = lineCount; lines_ >= 1; lines_--) {
    const from = best[lines_]![end]!.from
    lines.unshift(words.slice(from, end).join(' '))
    end = from
  }
  return lines
}

/**
 * The original text first, then balanced word wraps of a plain (single paragraph)
 * note into more or fewer lines, fewest lines first. `maxBlockWidthPx` is the room the
 * note's own circuit has; a block grows by one line height per line.
 */
export function getNoteTextVariants(label: string, maxBlockWidthPx: number): NoteTextVariant[] {
  const original = normalizeCircuitNotesText(label)
  const originalLines = getCircuitNotesVisualLines(original).length
  const variants: NoteTextVariant[] = [{ text: original, lineCount: originalLines }]
  if (!original || original.includes('\n')) return variants
  const words = original.split(/\s+/).filter(Boolean)
  const fitLines = Math.floor((maxBlockWidthPx - 2 * CIRCUIT_NOTES_PAINT_PADDING) / CIRCUIT_NOTES_LINE_HEIGHT)
  const maxLines = Math.min(MAX_WRAP_LINES, words.length, fitLines)
  const seen = new Set([original])
  for (let lineCount = 1; lineCount <= maxLines; lineCount++) {
    const lines = wrapWordsBalanced(words, lineCount)
    if (!lines) continue
    const text = lines.join('\n')
    if (seen.has(text)) continue
    // The renderer wraps any line wider than the cap; only keep splits it draws as given.
    if (lines.some((line) => measureCircuitNotesLineWidth(line) > CIRCUIT_NOTES_MAX_WIDTH)) continue
    if (getCircuitNotesVisualLines(text).length !== lineCount) continue
    seen.add(text)
    variants.push({ text, lineCount })
  }
  return variants
}

/** Painted rectangle of a vertical note with this text at an anchor. */
export function getVerticalNoteRect(text: string, anchorX: number, anchorY: number): PaintRect {
  const paint = getCircuitNotesPaintBounds(text, 'vertical')
  return { x: anchorX + paint.left, y: anchorY + paint.top, width: paint.width, height: paint.height }
}
