import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import type { ExportPaperSize } from '../pageSizes'
import type { PaintRect } from './eendraadPaintRegions'
import {
  EENDRAAD_MIN_SYMBOL_MM,
  EENDRAAD_SYMBOL_ARTWORK_PX,
  getEendraadBoardScale,
} from './eendraadSlicing'

export interface EendraadSymbolSizeReport {
  panelId: string
  title: string
  /** Printed size of a symbol's artwork, in mm, at the scale the export will use. */
  symbolMm: number
  belowMinimum: boolean
}

/**
 * Printed symbol size per one-wire board for the chosen paper size, using the same scale
 * the export prints with. Detached supply frames and empty boards are not reported.
 */
export function getEendraadSymbolSizeReports(
  panelLayouts: BottomUpPanelLayout[],
  paperSize: ExportPaperSize,
  getPanelTitle: (panelLayout: BottomUpPanelLayout) => string,
  getFreeNotes?: (panelLayout: BottomUpPanelLayout) => readonly PaintRect[],
  /** Scale of a board printed on a one-page sheet; undefined for one on its ordinary pages. */
  getSheetScale?: (panelLayout: BottomUpPanelLayout) => number | undefined,
): EendraadSymbolSizeReport[] {
  return panelLayouts.flatMap((panelLayout) => {
    if (panelLayout.frameRole === 'supply' || panelLayout.circuits.length === 0) return []
    const title = getPanelTitle(panelLayout)
    const scale = getSheetScale?.(panelLayout) ??
      getEendraadBoardScale(panelLayout, paperSize, title, getFreeNotes?.(panelLayout))
    const symbolMm = scale * EENDRAAD_SYMBOL_ARTWORK_PX
    return [{
      panelId: panelLayout.diagramId ?? panelLayout.panel.id,
      title: title.split('\n')[0] ?? title,
      symbolMm,
      // Rounded to the shown tenth, so a board never reads "5,0 mm" while flagged.
      belowMinimum: Math.round(symbolMm * 10) / 10 < EENDRAAD_MIN_SYMBOL_MM,
    }]
  })
}

export function getUndersizedEendraadBoards(
  panelLayouts: BottomUpPanelLayout[],
  paperSize: ExportPaperSize,
  getPanelTitle: (panelLayout: BottomUpPanelLayout) => string,
  getFreeNotes?: (panelLayout: BottomUpPanelLayout) => readonly PaintRect[],
  getSheetScale?: (panelLayout: BottomUpPanelLayout) => number | undefined,
): EendraadSymbolSizeReport[] {
  return getEendraadSymbolSizeReports(panelLayouts, paperSize, getPanelTitle, getFreeNotes, getSheetScale).filter((report) => report.belowMinimum)
}
