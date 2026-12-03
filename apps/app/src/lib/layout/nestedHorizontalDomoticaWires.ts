/**
 * Wires of a domotica module nested on an output of a horizontal module, drawn horizontal as well:
 * the output chain of its parent already runs up to its feed point (its anchor), so what remains is
 * the feed stub up to the bottom edge of its body and the output chains on its own ports, exactly as
 * for the top-level module, recursively for the modules nested on those outputs.
 */
import type { Circuit, Endpoint, WireSegment } from '@/types/schema'
import { generateId } from '@/utils'
import { DOMOTICA_BRANCH_LEAD } from '@/lib/domoticaLayout'
import { getDomoticaEndpointInputDomain } from '@/lib/eendraad/domoticaOutputOrdering'
import type { DEFAULT_ELECTRICAL_DOMAIN } from '@/lib/symbols'
import type { LayoutNode } from './layoutTree'
import { buildHorizontalDomoticaFeedStub } from './deriveHorizontalDomoticaFeed'
import { getHorizontalDomoticaColumns } from './domoticaHorizontalColumns'
import {
  getHorizontalDomoticaAnchorFromBounds,
  getHorizontalDomoticaGeometry,
  getHorizontalDomoticaInset,
  getHorizontalDomoticaOutputCount,
  isDrawnHorizontalDomotica,
} from './domoticaHorizontalGeometry'
import type { getCircuitWirePropertiesForDomain } from './circuitWireDerivationSupport'

type CircuitWireProps = ReturnType<typeof getCircuitWirePropertiesForDomain>
type WireDomain = typeof DEFAULT_ELECTRICAL_DOMAIN
type OutputWire = NonNullable<NonNullable<Endpoint['domoticaProps']>['endpointOutputWires']>[number]

/** Writes the wires of one output of a module: the chain from `port` along the symbols standing on it. */
export type DomoticaOutputChainWriter = (
  sourceNode: LayoutNode,
  group: 'endpoint',
  index: number,
  outputY: number,
  fallbackLead: number,
  wireProps: Partial<CircuitWireProps> | undefined,
  baseProps: CircuitWireProps,
  domain: WireDomain,
  port?: { x: number; y: number }
) => void

/**
 * A module nested under a horizontal module is placed by its anchor, so its wires run to the anchor
 * and not to the centre of its body: the same node with its bounds moved to the feed point. Any
 * other node is returned as it is.
 */
export function getNestedHorizontalDomoticaFeedNode(node: LayoutNode, endpoints: readonly Endpoint[]): LayoutNode {
  const endpoint = node.domainRef as Endpoint | undefined
  if (node.type !== 'endpoint' || !endpoint?.domoticaChildProps || !isDrawnHorizontalDomotica(endpoint, endpoints)) return node
  const anchor = getHorizontalDomoticaAnchorFromBounds(node.bounds, getHorizontalDomoticaInset(endpoint))
  return { ...node, bounds: { ...node.bounds, x: anchor.x, y: anchor.y } }
}

export function appendNestedHorizontalDomoticaWires(input: {
  /** The nested module's node, bounds at its anchor (see `getNestedHorizontalDomoticaFeedNode`). */
  sourceNode: LayoutNode
  ancestry: ReadonlySet<string>
  endpointNodes: readonly LayoutNode[]
  circuit: Circuit
  panelId: string
  segments: WireSegment[]
  trunkDomainAtBranch: Parameters<typeof getDomoticaEndpointInputDomain>[2]
  baseProps: CircuitWireProps
  addOutputChain: DomoticaOutputChainWriter
}): void {
  const { sourceNode, circuit, segments } = input
  const sourceId = sourceNode.domainId
  const source = sourceNode.domainRef as Endpoint | undefined
  if (!sourceId || source?.symbol !== 'domotica' || input.ancestry.has(sourceId)) return
  const body = getHorizontalDomoticaGeometry(
    { x: sourceNode.bounds.x, y: sourceNode.bounds.y },
    getHorizontalDomoticaOutputCount(source),
    getHorizontalDomoticaColumns(source, circuit.endpoints),
    getHorizontalDomoticaInset(source)
  )
  const domain = getDomoticaEndpointInputDomain(circuit, sourceId, input.trunkDomainAtBranch)
  // The wire of the parent's output chain that runs into this module is its feed.
  const feed = [...segments].reverse().find((segment) => segment.toElementId === sourceId)
  segments.push(buildHorizontalDomoticaFeedStub({
    id: generateId(), body, feed, fallback: input.baseProps, panelId: input.panelId,
    circuitId: circuit.id, domain, moduleId: sourceId,
  }))
  const outputWires: readonly (OutputWire | undefined)[] = source.domoticaProps?.endpointOutputWires ?? []
  for (const port of body.outputs) {
    input.addOutputChain(
      sourceNode, 'endpoint', port.index, port.y, DOMOTICA_BRANCH_LEAD,
      outputWires[port.index], input.baseProps, domain, port
    )
  }
  const ancestry = new Set(input.ancestry).add(sourceId)
  for (const childNode of input.endpointNodes) {
    const child = childNode.domainRef as Endpoint | undefined
    if (child?.symbol === 'domotica' && child.domoticaChildProps?.parentEndpointId === sourceId) {
      appendNestedHorizontalDomoticaWires({ ...input, sourceNode: childNode, ancestry })
    }
  }
}
