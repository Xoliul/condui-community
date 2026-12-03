/**
 * The supply feed label ("3N400V · 32 A") on two lines, for export packing only.
 *
 * The label hangs left of the supply symbol, so on a board whose supply sits at the left
 * edge it is the leftmost painted thing. Splitting it at its separator narrows that edge.
 * One helper serves a supply drawn inside its board and one drawn in its own frame: both
 * carry `drawsSupplyAssembly` and the same assembly block.
 */

import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import {
  LAYOUT_CONSTANTS,
  SUPPLY_VOLTAGE_LABEL_FONT_SIZE,
  SUPPLY_VOLTAGE_LABEL_X_OFFSET,
} from '@/lib/layout/bottomUpLayoutConstants'
import { measureSymbolLabelTextWidth } from '@/lib/symbolLabelTextWidth'

const FEED_LABEL_SEPARATOR = ' · '
/** Konva name of the feed label text, so an export clone can rewrite it. */
export const SUPPLY_FEED_LABEL_NODE_NAME = 'supply-voltage-label'
const MIN_SAVED_PX = 1

export interface FeedLabelWrap {
  /** The two lines, split at the separator. */
  lines: [string, string]
  /** How far the assembly's left edge moves right once the label is on two lines. */
  savedLeftPx: number
  /** The assembly block's left edge today. */
  assemblyLeft: number
}

export function splitSupplyFeedLabel(label: string): [string, string] | null {
  const at = label.indexOf(FEED_LABEL_SEPARATOR)
  if (at <= 0) return null
  const first = label.slice(0, at).trim()
  const second = label.slice(at + FEED_LABEL_SEPARATOR.length).trim()
  return first && second ? [first, second] : null
}

function measure(text: string): number {
  return measureSymbolLabelTextWidth(text, 'Figtree', SUPPLY_VOLTAGE_LABEL_FONT_SIZE)
}

/**
 * The two-line feed label and how much narrower it makes the supply assembly, or null
 * when this layout draws no supply, has no label to split, or the label is not what
 * reaches furthest left.
 */
export function resolveFeedLabelWrap(panelLayout: BottomUpPanelLayout): FeedLabelWrap | null {
  // supplyFeedLabel is only set on a frame that paints the supply source, in its own frame or its board.
  const label = panelLayout.supplyFeedLabel
  const lines = label ? splitSupplyFeedLabel(label) : null
  const supply = panelLayout.supply
  if (!label || !lines || !supply) return null

  const fullWidth = measure(label)
  const wrappedWidth = Math.max(measure(lines[0]), measure(lines[1]))
  // The label is right aligned against the symbol's left side, so its ink reaches fullWidth left of that.
  const inkLeftToday = supply.x - SUPPLY_VOLTAGE_LABEL_X_OFFSET - fullWidth
  const assembly = panelLayout.layoutBlocks?.find(
    (block) => block.kind === 'supply-assembly' && Math.abs(block.x - inkLeftToday) <= 2,
  )
  if (!assembly) return null

  // The assembly still has to hold everything else it is made of.
  const symbol = LAYOUT_CONSTANTS.SYMBOL_SIZE
  const otherLefts = [
    supply.x - symbol,
    ...(panelLayout.ground ? [panelLayout.ground.x - symbol] : []),
    ...(panelLayout.supplyDevices ?? []).map((device) => device.x - symbol),
    ...(panelLayout.mainBus ? [panelLayout.mainBus.x] : []),
  ]
  const newLeft = Math.min(assembly.x + (fullWidth - wrappedWidth), ...otherLefts)
  const savedLeftPx = newLeft - assembly.x
  if (savedLeftPx < MIN_SAVED_PX) return null
  return { lines, savedLeftPx, assemblyLeft: assembly.x }
}
