/**
 * Which one-wire pages the A3 "fit on one page" option makes. The export, the dialog's page
 * count and its symbol-size warning all read this one plan.
 */

import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import { getEendraadPackingTitle } from './eendraadPackingTitle'
import { orderEendraadLayoutsForExport } from './exportPlan'
import { getEendraadPackingFreeNotes } from './slicing/eendraadFreeNotes'
import { fitEendraadBoardsOnSheet, type EendraadSheetLayout, type SheetBoardInput } from './slicing/eendraadSheetFit'
import { estimateEendraadPageCount } from './slicing/eendraadSlicing'
import type { ExportOptions } from './types'

export type EendraadSheetPlanItem =
  | { kind: 'sheet'; sheet: EendraadSheetLayout; pageCount: 1 }
  /** Printed as without the option: it already is one page, or it cannot fit on one. */
  | { kind: 'pages'; panelLayout: BottomUpPanelLayout; pageCount: number }

type SheetPlanProject = Parameters<typeof getEendraadPackingTitle>[0] &
  Parameters<typeof getEendraadPackingFreeNotes>[0]

/** The option exists for A3 only; on A4 a stored choice has no effect. */
export function fitsEendraadOnOnePage(
  options: Pick<ExportOptions, 'paperSize' | 'eendraadFitOnePage'>
): boolean {
  return options.paperSize === 'A3' && options.eendraadFitOnePage === true
}

/** All boards on one sheet; when that would be unreadable, one sheet per board. */
export function planEendraadSheets(
  project: SheetPlanProject,
  layouts: BottomUpPanelLayout[]
): EendraadSheetPlanItem[] {
  const inputs: SheetBoardInput[] = orderEendraadLayoutsForExport(layouts, project).map((panelLayout) => ({
    panelLayout,
    title: getEendraadPackingTitle(project, panelLayout.panel),
    freeNotes: getEendraadPackingFreeNotes(project, panelLayout),
  }))
  const together = inputs.length > 1 ? fitEendraadBoardsOnSheet(inputs) : null
  if (together) return [{ kind: 'sheet', sheet: together, pageCount: 1 }]
  return inputs.map((input) => {
    const { panelLayout } = input
    const pageCount = estimateEendraadPageCount([panelLayout], 'A3', () => input.title, () => input.freeNotes)
    const sheet = pageCount > 1 ? fitEendraadBoardsOnSheet([input]) : null
    return sheet ? { kind: 'sheet', sheet, pageCount: 1 } : { kind: 'pages', panelLayout, pageCount }
  })
}

/** Printed scale of a board that shares or fills a sheet; undefined when it keeps its ordinary pages. */
export function getSheetScale(plan: readonly EendraadSheetPlanItem[], panelLayout: BottomUpPanelLayout): number | undefined {
  for (const item of plan) {
    if (item.kind === 'sheet' && item.sheet.boards.some((board) => board.panelLayout === panelLayout)) return item.sheet.scale
  }
  return undefined
}
