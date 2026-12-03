import { resolveModuleWidthCols } from '@/lib/panel/panelGridLayout'
import { panelGridModuleRefKey } from '@/lib/panel/panelGridModuleRef'
import { fitsInPanelGridField, getPanelGridFieldLayout, getPanelGridTotalColumns } from '@/lib/panel/panelGridFields'
import { buildOccupancy, findOnRow, findOverflowSlot, isFree, reserve } from '@/lib/panel/panelRowChange'
import { panelGridUnitsToModules, panelModulesToGridUnits } from '@/lib/panel/panelGridUnits'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import type { Panel, PanelGridConfig, PanelGridModuleRef, PanelGridSlot } from '@/types/schema'

/**
 * Make room on the panel when arc-fault detection widens a module, and put the moved
 * modules back when it is switched off again. Only the main grid is rearranged.
 */
export function repackForArcFaultChange(
  panels: Panel[],
  ref: PanelGridModuleRef,
  project: ProjectWithOptionalV2Electrical,
  updates: object,
): void {
  if (!('arcFaultDetection' in updates)) return
  const turnedOn = (updates as { arcFaultDetection?: boolean }).arcFaultDetection === true
  const key = panelGridModuleRefKey(ref)
  for (const panel of panels) {
    const grid = panel.gridView
    const slot = grid?.slots?.find((candidate) => panelGridModuleRefKey(candidate.module) === key)
    if (grid && slot) {
      if (turnedOn) makeRoom(grid, slot, project, key)
      else restore(grid, project, key)
    }
    repackForArcFaultChange(panel.subPanels, ref, project, updates)
  }
}

function widthUnits(slot: PanelGridSlot, project: ProjectWithOptionalV2Electrical): number {
  return panelModulesToGridUnits(resolveModuleWidthCols(slot.module, project, slot))
}

/** Move a slot and remember where it came from, so switching AFDD off can undo it. */
function moveSlot(slot: PanelGridSlot, row: number, colUnits: number, by: string): void {
  const home = slot.arcFaultShift?.by === by ? slot.arcFaultShift : { row: slot.row, col: slot.col }
  slot.row = row
  slot.col = panelGridUnitsToModules(colUnits)
  slot.arcFaultShift = { by, row: home.row, col: home.col, toRow: slot.row, toCol: slot.col }
}

function makeRoom(
  grid: PanelGridConfig,
  widened: PanelGridSlot,
  project: ProjectWithOptionalV2Electrical,
  by: string,
): void {
  const columns = panelModulesToGridUnits(getPanelGridTotalColumns(grid))
  const fields = getPanelGridFieldLayout(grid)
  const widthOf = (slot: PanelGridSlot) => resolveModuleWidthCols(slot.module, project, slot)
  const fits = (start: number, width: number) =>
    start + width <= columns && (fields.fields < 2 || fitsInPanelGridField(fields, start, width))
  const start = panelModulesToGridUnits(widened.col)
  // Already in the overflow band or on a terminal rail: nothing on the grid is in its way.
  if (widened.row < 0 || widened.row >= grid.rows || start >= columns || widened.terminalStripRail) return

  const evicted: PanelGridSlot[] = []
  if (!fits(start, widthUnits(widened, project))) {
    evicted.push(widened)
  } else {
    let end = start + widthUnits(widened, project)
    const following = grid.slots
      .filter((slot) => slot !== widened && !slot.terminalStripRail && slot.row === widened.row)
      .filter((slot) => panelModulesToGridUnits(slot.col) >= start && panelModulesToGridUnits(slot.col) < columns)
      .sort((a, b) => a.col - b.col)
    for (const slot of following) {
      if (!evicted.length && panelModulesToGridUnits(slot.col) >= end) break
      const width = widthUnits(slot, project)
      // Once one module no longer fits, the rest move with it so their order is kept.
      if (!evicted.length && fits(end, width)) {
        moveSlot(slot, slot.row, end, by)
        end += width
      } else {
        evicted.push(slot)
      }
    }
  }
  if (!evicted.length) return

  const used = buildOccupancy(grid.slots.filter((slot) => !evicted.includes(slot)), widthOf)
  // Same row first, then the nearest rows.
  const rows = Array.from({ length: grid.rows }, (_, row) => row)
    .sort((a, b) => Math.abs(a - widened.row) - Math.abs(b - widened.row) || b - a)
  for (const slot of evicted) {
    const width = widthUnits(slot, project)
    let target: { row: number; col: number } | undefined
    for (const row of rows) {
      const col = findOnRow(used, row, 0, width, columns, fields)
      if (col != null) {
        target = { row, col }
        break
      }
    }
    target ??= findOverflowSlot(used, grid.rows, columns, width, grid.feedFromTop)
    reserve(used, target.row, target.col, width)
    moveSlot(slot, target.row, target.col, by)
  }
}

function restore(grid: PanelGridConfig, project: ProjectWithOptionalV2Electrical, by: string): void {
  const widthOf = (slot: PanelGridSlot) => resolveModuleWidthCols(slot.module, project, slot)
  const marked = grid.slots.filter((slot) => slot.arcFaultShift?.by === by)
  // A module somebody has dragged since then stays where they put it.
  const returning = marked.filter(
    (slot) => slot.row === slot.arcFaultShift!.toRow && slot.col === slot.arcFaultShift!.toCol,
  )
  const used = buildOccupancy(grid.slots.filter((slot) => !returning.includes(slot)), widthOf)
  for (const slot of returning.sort((a, b) => a.arcFaultShift!.col - b.arcFaultShift!.col)) {
    const home = slot.arcFaultShift!
    const width = widthUnits(slot, project)
    const col = panelModulesToGridUnits(home.col)
    if (isFree(used, home.row, col, width)) {
      slot.row = home.row
      slot.col = home.col
    }
    reserve(used, slot.row, panelModulesToGridUnits(slot.col), width)
  }
  for (const slot of marked) delete slot.arcFaultShift
}
