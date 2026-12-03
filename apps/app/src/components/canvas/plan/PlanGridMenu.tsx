import { Crosshair, Magnet } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ToggleOption } from '@/components/common/ToggleOption'
import { PlanGridSizeControl } from '@/components/canvas/plan/PlanGridSizeControl'
import { VisibilityEyeButton } from '@/components/plan/SitplanVisibilityControls'
import type { ViewState } from '@/types/ui'

/** Grid options of the plan canvas: visibility, size, intensity and the two snap modes. */
export function PlanGridMenu({
  planView,
  applyPlanView,
  canEditFloorPlan,
  language,
}: {
  planView: ViewState
  applyPlanView: (view: Partial<ViewState>) => void
  canEditFloorPlan: boolean
  language: string
}) {
  const { t } = useTranslation()
  const gridIntensity = planView.gridIntensity ?? 75
  return (
    <div className="w-[260px] max-w-full space-y-3 rounded-md border border-gray-200 bg-white p-3 text-xs text-gray-700 shadow-lg dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200">
      {canEditFloorPlan && (
        <div className="grid gap-1.5">
          <ToggleOption
            icon={Magnet}
            label={t('canvas.snap')}
            checked={planView.snapToGrid}
            onChange={(snapToGrid) => applyPlanView({ snapToGrid })}
          />
          <ToggleOption
            icon={Crosshair}
            label={t('canvas.projectedSnap')}
            checked={planView.snapToProjection ?? true}
            onChange={(snapToProjection) => applyPlanView({ snapToProjection })}
          />
        </div>
      )}

      <div className={`space-y-3 ${canEditFloorPlan ? 'border-t border-gray-200 pt-3 dark:border-gray-700' : ''}`}>
        <div className="space-y-1">
          <div className="flex items-center justify-between text-gray-600 dark:text-gray-300">
            <span>{t('canvas.gridOpacity')}</span>
            <span className="tabular-nums">
              {Math.round((Math.min(gridIntensity, 75) / 75) * 100)}%
            </span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              min={0}
              max={100}
              value={gridIntensity}
              aria-label={t('canvas.gridOpacity')}
              onChange={(e) => applyPlanView({ gridIntensity: Number(e.target.value) })}
              className="h-1.5 min-w-0 flex-1 appearance-none rounded bg-gray-300 dark:bg-gray-600"
            />
            <VisibilityEyeButton
              label={t('canvas.grid')}
              checked={planView.showGrid}
              onChange={(showGrid) => applyPlanView({ showGrid })}
            />
          </div>
        </div>
        <div className={`space-y-1 ${planView.showGrid ? '' : 'pointer-events-none opacity-50'}`}>
          <PlanGridSizeControl
            gridSize={planView.gridSize}
            language={language}
            label={t('canvas.gridSize')}
            onGridSizeChange={(gridSize) => applyPlanView({ gridSize })}
          />
        </div>
      </div>
    </div>
  )
}
