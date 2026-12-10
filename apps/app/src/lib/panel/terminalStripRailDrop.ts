import { clamp } from '@/lib/geometry'
import type { PanelGridModuleRef } from '@/types/schema'
import { panelGridModuleRefKey } from '@/lib/eendraad/projectElectricalDomain'
import {
  CELL_H,
  CELL_W,
  ROW_STRIDE,
  TERMINAL_STRIP_RAIL_H,
  getTerminalStripTopOffset,
  snapTerminalStripPlacementCol,
  snapToGrid,
  type ModulePlacement,
  type TerminalRailGridHolder,
} from '@/lib/panel/panelGridLayout'
import { MIN_PANEL_GRID_MODULE_WIDTH, normalizePanelModuleMeasure } from '@/lib/panel/panelGridUnits'
import { PANEL_SCENE_FRAME_MARGIN } from '@/lib/panel/panelScene'

export type TerminalStripRail = 'top' | 'bottom'

type DropPlacement = ModulePlacement & { inSupplyPanel?: boolean }

export interface TerminalStripDropInput {
  /** Board or enclosure that carries the terminal strip rail flags. */
  holder: TerminalRailGridHolder
  /** Dragged module's left edge, in pixels from the left edge of the DIN grid. */
  localX: number
  /** Dragged module's top edge, in pixels from the top of the panel frame. */
  panelLocalY: number
  panelFrameHeight: number
  /** DIN rows a strip can be dropped on. */
  rows: number
  /** DIN rows hidden above the first row (junction panels). */
  rowOffset?: number
  moduleCols: number
  maxCol: number
  shiftKey: boolean
  /** Key of the dragged module; it never collides with itself or its own members. */
  selfKey: string
  placements: DropPlacement[]
}

export interface TerminalStripDrop {
  rail?: TerminalStripRail
  /** DIN row under the cursor; the slot row is 0 on a rail. */
  row: number
  slotRow: number
  col: number
  /** The drop overlaps another strip on the same rail or DIN row. */
  invalid: boolean
}

/** Frame-local top of the bottom rail. */
export function getTerminalStripBottomRailFrameY(panelFrameHeight: number): number {
  return panelFrameHeight - PANEL_SCENE_FRAME_MARGIN - TERMINAL_STRIP_RAIL_H
}

/**
 * Decide the rail by which row top the dragged top edge is nearest, the same rule that
 * snaps DIN rows, so the rails behave identically at the top and the bottom.
 */
export function detectTerminalStripRail(
  input: Pick<
    TerminalStripDropInput,
    'holder' | 'panelLocalY' | 'panelFrameHeight' | 'rows' | 'rowOffset'
  >
): TerminalStripRail | undefined {
  const config = input.holder?.gridView
  const dinTop = PANEL_SCENE_FRAME_MARGIN + getTerminalStripTopOffset(input.holder)
  if (config?.terminalStripTopRail) {
    const firstRowTop = dinTop + (input.rowOffset ?? 0) * ROW_STRIDE
    if (input.panelLocalY <= (PANEL_SCENE_FRAME_MARGIN + firstRowTop) / 2) return 'top'
  }
  if (config?.terminalStripBottomRail) {
    const lastRowTop = dinTop + ((input.rowOffset ?? 0) + Math.max(1, input.rows) - 1) * ROW_STRIDE
    const railTop = getTerminalStripBottomRailFrameY(input.panelFrameHeight)
    if (input.panelLocalY >= (lastRowTop + railTop) / 2) return 'bottom'
  }
  return undefined
}

/** Frame-local top edge where a resolved drop is drawn. */
export function getTerminalStripDropFrameY(
  input: Pick<TerminalStripDropInput, 'holder' | 'panelFrameHeight' | 'rowOffset'>,
  drop: Pick<TerminalStripDrop, 'rail' | 'row'>
): number {
  if (drop.rail === 'top') return PANEL_SCENE_FRAME_MARGIN
  if (drop.rail === 'bottom') return getTerminalStripBottomRailFrameY(input.panelFrameHeight)
  return (
    PANEL_SCENE_FRAME_MARGIN +
    getTerminalStripTopOffset(input.holder) +
    (drop.row + (input.rowOffset ?? 0)) * ROW_STRIDE
  )
}

/**
 * Resolve a terminal strip drop (rail, row, snapped column, collision) in one place,
 * so the preview and the committed slot always agree.
 */
export function resolveTerminalStripDrop(input: TerminalStripDropInput): TerminalStripDrop {
  const rowOffset = input.rowOffset ?? 0
  const rail = detectTerminalStripRail(input)
  const localY =
    input.panelLocalY -
    PANEL_SCENE_FRAME_MARGIN -
    getTerminalStripTopOffset(input.holder) -
    rowOffset * ROW_STRIDE
  const row = clamp(snapToGrid(input.localX, localY + CELL_H / 2).row, 0, Math.max(0, input.rows - 1))
  const others = input.placements.filter(
    (other) =>
      !other.inSupplyPanel &&
      !other.junctionPanelTerminal &&
      panelGridModuleRefKey(other.ref) !== input.selfKey &&
      !other.terminalStripMemberRefs?.some((member) => panelGridModuleRefKey(member) === input.selfKey)
  )
  const col = snapTerminalStripPlacementCol(
    input.localX,
    input.moduleCols,
    input.maxCol,
    row,
    others,
    input.shiftKey,
    rail
  )
  const invalid = others.some((other) => {
    if (other.terminalStripRail !== rail) return false
    if (!rail && other.row !== row) return false
    const otherCols = Math.max(
      MIN_PANEL_GRID_MODULE_WIDTH,
      normalizePanelModuleMeasure(other.width / CELL_W)
    )
    return col < other.col + otherCols && other.col < col + input.moduleCols
  })
  return { rail, row, slotRow: rail ? 0 : row, col, invalid }
}


/**
 * One physical strip may stand for several logical members (same terminal strip id).
 * Only the dragged or resized representative keeps a slot; a stale sibling slot would win the
 * representative choice on a later render and make the strip jump back.
 */
export function withoutTerminalStripSiblingSlots<T extends { module: PanelGridModuleRef }>(
  slots: T[],
  placement: Pick<ModulePlacement, 'ref' | 'terminalStripMemberRefs'>
): T[] {
  const ownKey = panelGridModuleRefKey(placement.ref)
  const siblingKeys = new Set(
    (placement.terminalStripMemberRefs ?? []).map(panelGridModuleRefKey)
  )
  siblingKeys.delete(ownKey)
  if (siblingKeys.size === 0) return slots
  return slots.filter((slot) => !siblingKeys.has(panelGridModuleRefKey(slot.module)))
}
