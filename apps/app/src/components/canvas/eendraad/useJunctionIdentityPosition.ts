import type { Endpoint, SymbolLabelPosition } from '@/types/schema'
import { useProjectStore } from '@/stores/projectStore'
import { isDrawnHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'

/**
 * Where a junction's number goes on the one-wire. On a vertical domotica module's output the wires
 * run sideways, so it sits above the box instead of on the wire to its right. A terminal's number
 * sits below it, and to its right on a horizontal module, where the wire comes from below.
 */
export function useJunctionIdentityPosition(endpoint: Endpoint): SymbolLabelPosition {
  const parentId = endpoint.domoticaChildProps?.parentEndpointId
  const outputDirection = useProjectStore((state) => {
    const parent = parentId ? state.getEndpointById(parentId) : undefined
    // A module nested under a horizontal module is drawn horizontal too: its parents are looked up.
    const chain: Endpoint[] = []
    for (let next = parent; next && !chain.includes(next); ) {
      chain.push(next)
      const nextId = next.domoticaChildProps?.parentEndpointId
      next = nextId ? state.getEndpointById(nextId) : undefined
    }
    if (!parent) return undefined
    return isDrawnHorizontalDomotica(parent, chain) ? 'up' : 'sideways'
  })
  if (endpoint.symbol === 'terminal_strip') return outputDirection === 'up' ? 'right' : 'bottom'
  return outputDirection === 'sideways' ? 'top' : 'right'
}
