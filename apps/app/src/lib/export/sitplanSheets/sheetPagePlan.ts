import type { PlanRect } from './sheetTypes'

export interface SheetPlanSheet {
  /** 1-based, in reading order. */
  number: number
  rect: PlanRect
}

export interface SheetPanel {
  id: string
  name: string
}

export interface SheetPanelPoint {
  panelId: string
  x: number
  y: number
}

/** One detail page: a sheet (building) seen with the symbols of one panel, or of all panels. */
export interface SheetPageEntry {
  sheetNumber: number
  /** Null shows every panel's symbols on the page. */
  panelId: string | null
  panelName: string | null
  /** Page number in the finished PDF. */
  pageNumber: number
}

export interface SheetPagePlan {
  /** Detail pages in print order: building by building, panels in panel order within a building. */
  entries: SheetPageEntry[]
}

const contains = (rect: PlanRect, x: number, y: number) =>
  x >= rect.x && x <= rect.x + rect.width && y >= rect.y && y <= rect.y + rect.height

const distanceTo = (rect: PlanRect, x: number, y: number) => {
  const dx = Math.max(rect.x - x, 0, x - (rect.x + rect.width))
  const dy = Math.max(rect.y - y, 0, y - (rect.y + rect.height))
  return Math.hypot(dx, dy)
}

/** The sheet a point belongs to: the first one that contains it, else the nearest. */
function sheetForPoint(sheets: SheetPlanSheet[], x: number, y: number): SheetPlanSheet | undefined {
  const inside = sheets.find((sheet) => contains(sheet.rect, x, y))
  if (inside) return inside
  let best: SheetPlanSheet | undefined
  let bestDistance = Infinity
  for (const sheet of sheets) {
    const distance = distanceTo(sheet.rect, x, y)
    if (distance < bestDistance) {
      best = sheet
      bestDistance = distance
    }
  }
  return best
}

/**
 * Orders the detail pages of a split floor. The overview is page `firstPageNumber`; detail pages
 * follow it building by building. With `mergePanels` each building gets one page with all panels;
 * otherwise each panel that has symbols in a building gets its own page there.
 */
export function planSheetPages(input: {
  sheets: SheetPlanSheet[]
  /** Panels in print order. */
  panels: SheetPanel[]
  points: SheetPanelPoint[]
  mergePanels: boolean
  firstPageNumber: number
}): SheetPagePlan {
  const { sheets, panels, points, mergePanels } = input
  const panelsBySheet = new Map<number, Set<string>>()
  for (const point of points) {
    const sheet = sheetForPoint(sheets, point.x, point.y)
    if (!sheet) continue
    const set = panelsBySheet.get(sheet.number) ?? new Set<string>()
    set.add(point.panelId)
    panelsBySheet.set(sheet.number, set)
  }

  const entries: SheetPageEntry[] = []
  let pageNumber = input.firstPageNumber
  const add = (sheetNumber: number, panel: SheetPanel | null) => {
    pageNumber++
    entries.push({ sheetNumber, panelId: panel?.id ?? null, panelName: panel?.name ?? null, pageNumber })
  }
  for (const sheet of sheets) {
    const present = panelsBySheet.get(sheet.number)
    const sheetPanels = panels.filter((panel) => present?.has(panel.id))
    if (mergePanels || sheetPanels.length === 0) add(sheet.number, null)
    else for (const panel of sheetPanels) add(sheet.number, panel)
  }
  return { entries }
}
