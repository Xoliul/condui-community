import type { ProtectionDevice } from '@/types/schema'
import { isFedProtection } from '@/lib/eendraad/fedChildCircuit'
import type { ElectricalStructureRelationshipKind, StructureBasis, StructureSourceReference } from './types'

/** A protection placed on a horizontal domotica module output: it is fed from that output, not from a bus. */
export interface PendingFedFeed {
  protectionNodeId: string
  moduleEndpointId: string
  outputIndex: number
  src: StructureSourceReference
}

/** The pending feed of a fed head (none for any other protection). */
export function fedFeedOf(protection: ProtectionDevice, protectionNodeId: string, src: StructureSourceReference): PendingFedFeed[] {
  return isFedProtection(protection)
    ? [{ protectionNodeId, moduleEndpointId: protection.feedFrom.moduleEndpointId, outputIndex: protection.feedFrom.outputIndex, src }]
    : []
}

/** Draws each fed head's feeds edge from its module endpoint once every circuit exists; no `secondary-bus` node. */
export function emitFedFeeds(
  pending: readonly PendingFedFeed[],
  api: {
    resolve: (kind: string, canonicalId: string) => string | undefined
    missing: (targetKind: string, targetId: string, src: StructureSourceReference) => string
    edge: (
      kind: ElectricalStructureRelationshipKind,
      from: string,
      to: string,
      src: StructureSourceReference,
      basis?: StructureBasis,
      properties?: Record<string, unknown>
    ) => void
  }
): void {
  for (const { protectionNodeId, moduleEndpointId, outputIndex, src } of pending) {
    const moduleNodeId = api.resolve('endpoint', moduleEndpointId)
    if (moduleNodeId) {
      api.edge('feeds', moduleNodeId, protectionNodeId, src, { knowledge: 'explicit' }, {
        outputKey: `endpoint:${outputIndex}`, outputGroup: 'endpoint', outputIndex,
      })
    } else {
      api.edge('unresolved-reference', protectionNodeId, api.missing('endpoint', moduleEndpointId, src), src)
    }
  }
}
