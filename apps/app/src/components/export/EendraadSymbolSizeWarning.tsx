import { useMemo } from 'react'
import { AlertTriangle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { BottomUpLayoutResult } from '@/lib/layout/bottomUpLayout'
import type { ExportPaperSize } from '@/lib/export/pageSizes'
import { fitsEendraadOnOnePage, getSheetScale, planEendraadSheets } from '@/lib/export/eendraadSheetPlan'
import { getEendraadPackingTitle } from '@/lib/export/eendraadPackingTitle'
import { getEendraadPackingFreeNotes } from '@/lib/export/slicing/eendraadFreeNotes'
import { getUndersizedEendraadBoards } from '@/lib/export/slicing/eendraadSymbolSize'

type WarningProject = Parameters<typeof planEendraadSheets>[0]

/** One line per exported one-wire board whose symbols print below the minimum size. */
export function EendraadSymbolSizeWarning({
  enabled,
  project,
  layout,
  paperSize,
  fitOnePage = false,
}: {
  enabled: boolean
  project: WarningProject | null
  layout: BottomUpLayoutResult | null | undefined
  paperSize: ExportPaperSize
  /** The A3 one-page option; the reported sizes are then those of the shared sheet. */
  fitOnePage?: boolean
}) {
  const { t, i18n } = useTranslation()
  const boards = useMemo(() => {
    if (!enabled || !project || !layout) return []
    const plan = fitsEendraadOnOnePage({ paperSize: paperSize, eendraadFitOnePage: fitOnePage })
      ? planEendraadSheets(project, layout.panels)
      : []
    return getUndersizedEendraadBoards(layout.panels, paperSize, (panelLayout) =>
      getEendraadPackingTitle(project, panelLayout.panel),
      (panelLayout) => getEendraadPackingFreeNotes(project, panelLayout),
      (panelLayout) => getSheetScale(plan, panelLayout)
    )
  }, [enabled, project, layout, paperSize, fitOnePage])
  if (boards.length === 0) return null
  const format = new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 1, minimumFractionDigits: 1 })
  return (
    <div
      className="flex flex-col gap-1 text-sm text-amber-700 dark:text-amber-400"
      data-testid="export-symbol-size-warning"
    >
      {boards.map((board) => (
        <div key={board.panelId} className="flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
          <span>
            {t('export.dialog.symbolsSmall', '{{board}}: symbols {{size}} mm', {
              board: board.title,
              size: format.format(board.symbolMm),
              interpolation: { escapeValue: false },
            })}
          </span>
        </div>
      ))}
    </div>
  )
}
