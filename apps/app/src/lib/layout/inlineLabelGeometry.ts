import { measureSymbolLabelTextWidth } from '@/lib/symbolLabelTextWidth'

/** Font size of the one-wire name labels (output names and protection names). */
export const ONE_WIRE_NAME_LABEL_FONT_SIZE = 11
/** The painted text starts this far above the label's anchor y and is as tall as its font. */
const TEXT_TOP_OFFSET = 7
/** Glyphs sit a little below the middle of the line box; the box is shifted to hug them. */
const GLYPH_NUDGE = 0.5
const MIN_WIDTH = 8

export interface LabelRect {
  x: number
  y: number
  width: number
  height: number
}

/**
 * The box a name label's text actually occupies. `x` is the left edge for `left`, the right edge for
 * `right` and the middle for `center`; `y` is the label's anchor line (text is drawn from `y - 7`).
 */
export function getNameLabelTextRect(
  text: string,
  x: number,
  y: number,
  align: 'left' | 'center' | 'right' = 'left'
): LabelRect {
  const width = Math.max(MIN_WIDTH, measureSymbolLabelTextWidth(text, 'Figtree', ONE_WIRE_NAME_LABEL_FONT_SIZE))
  const height = ONE_WIRE_NAME_LABEL_FONT_SIZE + 2
  const left = align === 'left' ? x : align === 'right' ? x - width : x - width / 2
  return { x: left, y: y - TEXT_TOP_OFFSET - 1 + GLYPH_NUDGE, width, height }
}
