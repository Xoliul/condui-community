import type { TFunction } from 'i18next'
import React from 'react'
import SitplanVisibilityPanel from '@/components/plan/SitplanVisibilityPanel'
import CanvasFloatingControlRail from '@/components/canvas/CanvasFloatingControlRail'
import FloorSelectionDialog from '@/components/plan/FloorSelectionDialog'
import { FloatingControl } from '@/components/canvas/FloatingControls'
import { GridIcon, FloorIcon, VisibilityIcon } from '@/components/icons/UiIcons'
import { PlanGridMenu } from '@/components/canvas/plan/PlanGridMenu'
import { useCanvasViewerMode } from '@/components/canvas/CanvasViewerModeContext'

interface PlanCanvasViewRailOptions {
  openMenu: import('@/hooks/plan/usePlanCanvasToolState').PlanFloatingMenu
  t: TFunction
  applyOpenMenu: React.Dispatch<
    React.SetStateAction<import('@/hooks/plan/usePlanCanvasToolState').PlanFloatingMenu>
  >
  planView: import('@/types/ui').ViewState
  applyPlanView: (view: Partial<import('@/types/ui').ViewState>) => void
  canEditFloorPlan: boolean
  i18n: import('i18next').i18n
  activeFloorId: string | null
  isFloorPlanMode: boolean
  applyActiveFloor: (floorId: string | null) => void
  requestFitToView: (canvases: import('@/types/ui').CanvasType[]) => void
  activeTool: import('@/types/ui').PlanToolMode
}

export function PlanCanvasViewRail({
  openMenu,
  t,
  applyOpenMenu,
  planView,
  applyPlanView,
  canEditFloorPlan,
  i18n,
  activeFloorId,
  isFloorPlanMode,
  applyActiveFloor,
  requestFitToView,
  activeTool,
}: PlanCanvasViewRailOptions) {
  const showGridAndVisibilityControls = !useCanvasViewerMode()
  return (
    <CanvasFloatingControlRail
      side="right"
      verticalAlign="top"
      offsetPx={12}
      topOffsetPx={12}
      zIndex={30}
      menuOpen={showGridAndVisibilityControls ? openMenu !== null : openMenu === 'floor'}
      dataCanvasOverlayAnchor="right"
      dataCanvasOverlayPosition="top-right"
    >
      <>
        {/* Grid menu (rounded square) */}
        {showGridAndVisibilityControls ? (
          <FloatingControl
            icon={<GridIcon className="w-6 h-6 text-gray-700 dark:text-gray-200" />}
            label={t('canvas.grid')}
            helpTopic="plan"
            variant="menu"
            side="right"
            open={openMenu === 'grid'}
            onOpenChange={(next) => applyOpenMenu(next ? 'grid' : null)}
          >
            <PlanGridMenu
              planView={planView}
              applyPlanView={applyPlanView}
              canEditFloorPlan={canEditFloorPlan}
              language={i18n.language}
            />
          </FloatingControl>
        ) : null}

        {/* Floor selector (rounded square) */}
        <FloatingControl
          icon={<FloorIcon className="w-6 h-6 text-gray-700 dark:text-gray-200" />}
          label={t('floorSelection.selectFloor')} helpTopic="floors"
          variant="menu"
          side="right"
          open={openMenu === 'floor'}
          onOpenChange={(next) => applyOpenMenu(next ? 'floor' : null)}
        >
          <div className="rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 shadow-lg p-3 min-w-[360px] max-w-[min(92vw,460px)] text-xs">
            <FloorSelectionDialog
              currentFloorId={activeFloorId}
              showReferenceOverlayToggles={isFloorPlanMode}
              allowFloorDuplication
              readOnly={!canEditFloorPlan}
              onSelect={(floorId, options) => {
                applyActiveFloor(floorId)
                if (options?.fitToView) {
                  requestAnimationFrame(() => {
                    requestFitToView(['plan'])
                  })
                }
                if (options?.closeMenu ?? true) {
                  applyOpenMenu(null)
                }
              }}
              onCancel={() => applyOpenMenu(null)}
            />
          </div>
        </FloatingControl>

        {/* Visibility (rounded square) */}
        {showGridAndVisibilityControls ? (
          <FloatingControl
            icon={<VisibilityIcon className="w-6 h-6 text-gray-700 dark:text-gray-200" />}
            label={t('sitplanVisibility.title')}
            helpTopic="plan"
            variant="menu"
            side="right"
            mobileMenuFitCanvas
            open={openMenu === 'visibility'}
            onOpenChange={(next) => applyOpenMenu(next ? 'visibility' : null)}
          >
            <SitplanVisibilityPanel
              readOnly={!canEditFloorPlan}
              wireToolActive={activeTool === 'wiring'}
            />
          </FloatingControl>
        ) : null}
      </>
    </CanvasFloatingControlRail>
  )
}
