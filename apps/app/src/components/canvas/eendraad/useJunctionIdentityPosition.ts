import type { Endpoint, SymbolLabelPosition } from '@/types/schema'
import { useProjectStore } from '@/stores/projectStore'
import { isDrawnHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'

/**
 * Where a junction's number goes on the one-wire. On a vertical domotica module's output the wires
 * run sideways, so it sits above the box instead of on the wire to its right.
 */
export function useJunctionIdentityPosition(endpoint: Endpoint): SymbolLabelPosition {
  const parentId = endpoint.domoticaChildProps?.parentEndpointId
  const onSidewaysOutput = useProjectStore((state) => {
    const parent = parentId ? state.getEndpointById(parentId) : undefined
    // A module nested under a horizontal module is drawn horizontal too: its parents are looked up.
    const chain: Endpoint[] = []
    for (let next = parent; next && !chain.includes(next); ) {
      chain.push(next)
      const nextId = next.domoticaChildProps?.parentEndpointId
      next = nextId ? state.getEndpointById(nextId) : undefined
    }
    return !!parent && !isDrawnHorizontalDomotica(parent, chain)
  })
  if (endpoint.symbol === 'terminal_strip') return 'bottom'
  return onSidewaysOutput ? 'top' : 'right'
}
