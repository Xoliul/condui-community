import type { SymbolMetadata } from '@/lib/symbols'
import { getHitZoneBounds } from '@/lib/layout/findDropTarget'
import type { DropZoneHint } from './collectDropZoneHints'
import type { LayoutNode, LayoutTree } from './layoutTree'

const VENTILATION_AFTER_HVAC_GAP = 22

/** Adds a chain slot beside each furnace when dragging a ventilation unit. */
export function appendVentilationAfterHvacSourceHints(
  symbol: SymbolMetadata,
  layoutTree: LayoutTree,
  hints: DropZoneHint[]
): void {
  if (symbol.id !== 'ventilation') return
  const visit = (node: LayoutNode) => {
    if (node.type === 'endpoint') {
      const endpoint = node.domainRef as { id: string; symbol?: string } | undefined
      if (endpoint?.symbol === 'furnace') {
        const bounds = getHitZoneBounds(node, 'core')
        hints.push({
          nodeId: `ventilation-after-hvac-${endpoint.id}`,
          x: bounds.right + VENTILATION_AFTER_HVAC_GAP,
          y: (bounds.top + bounds.bottom) / 2,
          targetType: 'endpoint',
        })
      }
    }
    node.children.forEach(visit)
  }
  layoutTree.panels.forEach(visit)
}
