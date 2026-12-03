import { useEffect } from 'react'
import type { Selection } from '@/types/ui'
import { isKeyboardTypingTarget } from '@/lib/ui/keyboardTypingTarget'
import { useCanvasWindow } from '@/components/viewport/ViewportContext'
import { canvasSelectionFromItems } from '@/lib/ui/mixedCanvasSelection'

export type CanvasSelectableItem = { id: string; type: string }

const SELECT_ALL_BOUNDS = { x: -1_000_000_000, y: -1_000_000_000, width: 2_000_000_000, height: 2_000_000_000 }

export function selectionForCanvasItems(items: CanvasSelectableItem[]): Selection | null {
  const selectableTypes = new Set<string>([
    'panel', 'supplyPanel', 'auxiliaryEnclosure', 'protection', 'circuit', 'endpoint',
    'placement', 'wire', 'ground', 'supply', 'busSection', 'trunkDevice',
    'junctionPanelTerminal', 'frame', 'note', 'wall', 'wallPoint', 'door', 'window',
    'stair', 'stairPoint', 'graphicElement', 'infoBlock', 'structuralNode',
    'structuralConnection', 'document', 'oneWireReference',
  ])
  items = items.filter((item) => item.type !== 'wire' && selectableTypes.has(item.type))
  if (items.length === 0) return null
  return canvasSelectionFromItems(
    items.map((item) => ({
      id: item.id,
      type: item.type as Exclude<Selection['type'], null>,
    }))
  )
}

/** Shared Ctrl/Cmd+A routing and mixed-item selection semantics for editor canvases. */
export function useCanvasSelectAll(
  surface: 'plan' | 'eendraad' | 'panel' | 'structure' | 'documents',
  getItems: (bounds: typeof SELECT_ALL_BOUNDS) => CanvasSelectableItem[],
  setSelection?: (selection: Selection) => void,
  enabled = true
) {
  const ownerWindow = useCanvasWindow()
  useEffect(() => {
    if (!enabled) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== 'a' ||
        isKeyboardTypingTarget(event.target)
      ) return
      if (!ownerWindow.document.querySelector(`[data-canvas-surface="${surface}"]:hover`)) return
      event.preventDefault()
      const selection = selectionForCanvasItems(getItems(SELECT_ALL_BOUNDS))
      if (selection) setSelection?.(selection)
    }
    ownerWindow.addEventListener('keydown', handleKeyDown)
    return () => ownerWindow.removeEventListener('keydown', handleKeyDown)
  }, [enabled, getItems, ownerWindow, setSelection, surface])
}

export { SELECT_ALL_BOUNDS }
