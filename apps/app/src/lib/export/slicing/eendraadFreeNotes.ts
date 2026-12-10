/**
 * Free one-wire notes as page-packing ink (export only).
 *
 * The PDF redraws a free note as text at its anchor and keeps it on the page whose slice holds
 * that anchor, so it is neither in the rendered scene's ink nor in the cut points. Packing
 * therefore treats the note's real text box as ink (it collides with the title, QR, info box
 * and page edges), grows the board's bounds to hold it, and never cuts through it.
 */

import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import { queryOneWireNotes, type AnnotationProject } from '@/lib/projectV2/annotations'
import type { Note } from '@/types/schema'
import { noteContentToLines } from '@/utils/noteMarkdown'
import type { PaintRect } from './eendraadPaintRegions'

/** Painted width of one character, as the editor's note box and the PDF visibility test estimate it. */
const NOTE_CHAR_WIDTH_EM = 0.6
/** Ink padding around the drawn text. */
const NOTE_INK_PAD_PX = 2
/** A page cut stays at least this far from a free note's left and right edge. */
const NOTE_CUT_GAP_PX = 6

/** Text box of every free note of a panel, as the PDF draws it (anchor = top left of the text). */
export function getFreeNoteInkRects(notes: readonly Note[] | undefined, panelId: string): PaintRect[] {
  const rects: PaintRect[] = []
  for (const note of notes ?? []) {
    if (note.panelId && note.panelId !== panelId) continue
    if (!(note.text ?? '').trim()) continue
    const fontSize = note.fontSize || 12
    let width = 0
    let height = 0
    for (const line of noteContentToLines(note.text.trim(), fontSize)) {
      let lineWidth = 0
      for (const segment of line.segments) lineWidth += segment.text.length * (segment.fontSize || fontSize) * NOTE_CHAR_WIDTH_EM
      width = Math.max(width, lineWidth)
      height += line.lineHeight
    }
    if (!(width > 0 && height > 0) || !Number.isFinite(note.pos.x) || !Number.isFinite(note.pos.y)) continue
    rects.push({
      x: note.pos.x - NOTE_INK_PAD_PX,
      y: note.pos.y - NOTE_INK_PAD_PX,
      width: width + 2 * NOTE_INK_PAD_PX,
      height: height + 2 * NOTE_INK_PAD_PX,
    })
  }
  return rects
}

type Bounds = { x: number; y: number; width: number; height: number }

/**
 * The free notes a board draws: its slices hold a note by its anchor x, and the note must
 * touch the board's own area. A note anchored elsewhere belongs to another board.
 */
export function selectBoardFreeNotes(rects: readonly PaintRect[], bounds: Bounds): PaintRect[] {
  return rects.filter((rect) => {
    const anchorX = rect.x + NOTE_INK_PAD_PX
    if (anchorX < bounds.x || anchorX > bounds.x + bounds.width) return false
    return rect.y < bounds.y + bounds.height && rect.y + rect.height > bounds.y
  })
}

/** Bounds grown to hold every note; unchanged (same object) when they already do. */
export function extendBoundsToFreeNotes<T extends Bounds>(bounds: T, notes: readonly PaintRect[]): T {
  let left = bounds.x
  let top = bounds.y
  let right = bounds.x + bounds.width
  let bottom = bounds.y + bounds.height
  for (const note of notes) {
    left = Math.min(left, note.x)
    top = Math.min(top, note.y)
    right = Math.max(right, note.x + note.width)
    bottom = Math.max(bottom, note.y + note.height)
  }
  if (left === bounds.x && top === bounds.y && right === bounds.x + bounds.width && bottom === bounds.y + bounds.height) return bounds
  return { ...bounds, x: left, y: top, width: right - left, height: bottom - top }
}

/** Horizontal ranges no page cut may fall into. */
export function getFreeNoteCutBans(notes: readonly PaintRect[]): Array<{ left: number; right: number }> {
  return notes.map((note) => ({ left: note.x - NOTE_CUT_GAP_PX, right: note.x + note.width + NOTE_CUT_GAP_PX }))
}

export function isCutBanned(x: number, bans: ReadonlyArray<{ left: number; right: number }>): boolean {
  return bans.some((ban) => x > ban.left && x < ban.right)
}

/** Move a cut out of the bans, towards `startX` (the page start) while that keeps a page; otherwise past the note. */
export function moveCutOutOfBans(x: number, startX: number, bans: ReadonlyArray<{ left: number; right: number }>): number {
  let cut = x
  for (let pass = 0; pass <= bans.length; pass++) {
    const ban = bans.find((candidate) => cut > candidate.left && cut < candidate.right)
    if (!ban) return cut
    cut = ban.left > startX ? ban.left : ban.right
  }
  return cut
}

/** The free notes of a project that a board's export has to keep on its pages. */
export function getEendraadPackingFreeNotes(project: AnnotationProject, panelLayout: BottomUpPanelLayout): PaintRect[] {
  return getFreeNoteInkRects(queryOneWireNotes(project), panelLayout.panel.id)
}
