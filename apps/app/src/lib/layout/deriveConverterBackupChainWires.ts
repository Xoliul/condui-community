/** The wires between the protection and the devices of an inverter backup chain. */
import type { Circuit, WireSegment } from '@/types/schema'
import { generateId } from '@/utils'
import { DEFAULT_ELECTRICAL_DOMAIN } from '@/lib/symbols'
import {
  applyNodeWireInset,
  getCircuitWirePropertiesForDomain,
} from './circuitWireDerivationSupport'
import { getBackupChainNodes } from './trunkDeviceNodes'
import type { LayoutNode } from './layoutTree'

export function deriveConverterBackupChainWires(
  mcbNode: LayoutNode,
  circuit: Circuit,
  panelId: string
): WireSegment[] {
  const nodes = [mcbNode, ...getBackupChainNodes(mcbNode)]
  return nodes.slice(1).map((to, index) => {
    const from = nodes[index]!
    const fromPoint = { x: from.bounds.x, y: from.bounds.y }
    const toPoint = { x: to.bounds.x, y: to.bounds.y }
    const section = {
      fromElementType: index === 0 ? ('protection' as const) : ('endpoint' as const),
      fromElementId: from.domainId,
      toElementType: 'endpoint' as const,
      toElementId: to.domainId,
      domain: DEFAULT_ELECTRICAL_DOMAIN,
    }
    const properties = getCircuitWirePropertiesForDomain(
      circuit,
      DEFAULT_ELECTRICAL_DOMAIN,
      section
    )
    return {
      id: generateId(),
      type: 'branch',
      startPoint: applyNodeWireInset(fromPoint, toPoint, from),
      endPoint: applyNodeWireInset(toPoint, fromPoint, to),
      cable: properties.cable,
      panelId,
      circuitId: circuit.id,
      ...section,
      inTube: properties.inTube,
      wireRoute: properties.wireRoute,
      inWall: properties.inWall,
      // The line between two protections stays unlabelled unless the section asks for it.
      hideWireLabel: properties.hideWireLabel ?? true,
    }
  })
}
