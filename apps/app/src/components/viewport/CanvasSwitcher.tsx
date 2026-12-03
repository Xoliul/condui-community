import { useViewportWindowStore } from './ViewportWindowStore'
import { useTranslation } from 'react-i18next'
import type { CanvasType } from '@/types/ui'
import { LayoutSelector } from './LayoutSelector'
import { getAvailableCanvasTypes } from '@/lib/viewport/availableCanvasTypes'
import { CanvasSwitcherMenu } from './CanvasSwitcherMenu'

const CANVAS_TYPES: CanvasType[] = getAvailableCanvasTypes()

interface CanvasSwitcherProps {
  panelIndex: number
  currentCanvas: CanvasType
  compact?: boolean
  compactOrientation?: 'portrait' | 'landscape'
}

export function CanvasSwitcher({
  panelIndex,
  currentCanvas,
  compact = false,
  compactOrientation = 'portrait',
}: CanvasSwitcherProps) {
  const { t } = useTranslation()
  const setPanelCanvas = useViewportWindowStore((s) => s.setPanelCanvas)

  return (
    <CanvasSwitcherMenu
      currentCanvas={currentCanvas}
      canvasTypes={CANVAS_TYPES}
      onSelect={(type) => setPanelCanvas(panelIndex, type)}
      compact={compact}
      footer={(closeMenu) => (
        <>
          <div className="text-xs text-gray-500 dark:text-gray-400">
            {t('layout.presetLabel', 'Layout')}
          </div>
          <LayoutSelector
            compact={compact}
            compactOrientation={compactOrientation}
            sourcePanelIndex={panelIndex}
            onAfterPresetChange={closeMenu}
          />
        </>
      )}
    />
  )
}
