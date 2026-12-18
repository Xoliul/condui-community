import type { WireSegment } from '@/types/schema'
import { generateId } from '@/utils'
import type { LayoutNode } from './layoutTree'
import './layoutTreeFedSubtrees'

const EPSILON = 0.5

/**
 * The wire that joins a fed head to its module output. The output's own stub (drawn with the module)
 * ends at the lane; the head's riser starts at the lane too, so only a head that stands beside its port
 * (to keep the subtree clear of the output on its left) needs the piece between them. It carries the
 * stub's cable and route but no caption: the stub keeps that.
 */
export function deriveFedOutputJoinWires(head: LayoutNode, segments: readonly WireSegment[]): WireSegment[] {
  const { fedLaneY: laneY, fedPortX: portX } = head
  if (laneY == null || portX == null || Math.abs(head.bounds.x - portX) < EPSILON) return []
  const stub = segments.find(
    (segment) =>
      segment.type === 'branch' &&
      segment.domoticaOutputGroup === 'endpoint' &&
      Math.abs(segment.endPoint.x - portX) < EPSILON &&
      Math.abs(segment.endPoint.y - laneY) < EPSILON
  )
  if (!stub) return []
  return [{
    ...stub,
    id: generateId(),
    startPoint: { x: portX, y: laneY },
    endPoint: { x: head.bounds.x, y: laneY },
    toElementId: (head.domainRef as { id?: string } | undefined)?.id,
    toElementType: head.type === 'rcd' ? 'rcd' : 'protection',
    hideWireLabel: true,
    wireLabelOffsetAlongWire: undefined,
  }]
}
