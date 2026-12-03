import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { CANVAS_ICONS } from './CanvasIcons'
import type { CanvasType } from '@/types/ui'
import { FloatingControl } from '@/components/canvas/FloatingControls'
import { useCanvasWindow } from './ViewportContext'

interface CanvasSwitcherMenuProps {
  currentCanvas: CanvasType
  canvasTypes: readonly CanvasType[]
  onSelect: (type: CanvasType) => void
  compact?: boolean
  /** Extra menu section below the canvas list (the editor puts its layout presets here). */
  footer?: (closeMenu: () => void) => ReactNode
}

/**
 * The canvas picker's presentational part: the round menu button and its list of canvases. The
 * editor wraps it with viewport-panel state (`CanvasSwitcher`); the MCP viewer feeds it its own.
 */
export function CanvasSwitcherMenu({
  currentCanvas,
  canvasTypes,
  onSelect,
  compact = false,
  footer,
}: CanvasSwitcherMenuProps) {
  const { t } = useTranslation()
  const ownerWindow = useCanvasWindow()
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)

  // Close menu whenever the current canvas type changes (e.g. via swap)
  const [previousCanvas, setPreviousCanvas] = useState(currentCanvas)
  if (previousCanvas !== currentCanvas) {
    setPreviousCanvas(currentCanvas)
    setOpen(false)
  }

  // Close on outside pointer so the menu does not stay open over the canvas or other panels
  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      const root = rootRef.current
      if (root && !root.contains(e.target as Node)) setOpen(false)
    }
    ownerWindow.document.addEventListener('pointerdown', onPointerDown, true)
    return () => ownerWindow.document.removeEventListener('pointerdown', onPointerDown, true)
  }, [open, ownerWindow])

  const Icon = CANVAS_ICONS[currentCanvas]

  return (
    <div ref={rootRef} className="relative">
      <FloatingControl
        icon={<Icon className="w-5 h-5 text-gray-700 dark:text-gray-300" />}
        label={t(`views.${currentCanvas}`)} helpTopic="canvases"
        variant="menu"
        side="left"
        open={open}
        onOpenChange={setOpen}
        triggerTestId="canvas-menu-trigger"
        suppressTooltip={compact}
      >
        <div className="rounded-md bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-600 shadow-lg py-2 min-w-[220px] text-sm space-y-2">
          <div className="space-y-1">
            {canvasTypes.map((type) => {
              const TypeIcon = CANVAS_ICONS[type]
              const isActive = type === currentCanvas
              return (
                <button
                  key={type}
                  data-testid={`canvas-switcher-option-${type}`}
                  onClick={() => {
                    onSelect(type)
                    setOpen(false)
                  }}
                  className={`w-full flex items-center gap-2 px-3 py-1.5 text-sm rounded-md transition-colors ${
                    isActive
                      ? 'bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300'
                      : 'text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                  }`}
                >
                  <TypeIcon className="w-4 h-4" />
                  <span className="flex-1 text-left">{t(`views.${type}`)}</span>
                </button>
              )
            })}
          </div>
          {footer ? (
            <div className="border-t border-gray-200 dark:border-gray-700 pt-2 px-3 space-y-1">{footer(() => setOpen(false))}</div>
          ) : null}
        </div>
      </FloatingControl>
    </div>
  )
}
