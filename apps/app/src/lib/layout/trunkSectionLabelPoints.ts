import type { WireSegment } from '@/types/schema'
import { CIRCUIT_WIRE_LABEL_BASE_SPAN } from './trunkDeviceSpacing'

type Point2 = { x: number; y: number }

/**
 * Caption and route-symbol bounds of a trunk section above the circuit's first one (the cable above a trunk device).
 * Like the cable above a protection, its caption stays beside the section's start instead of centring on a long run,
 * and the last section's route symbols stop at the first row instead of running to the top of the trunk.
 */
export function getTrunkSectionLabelPoints(input: {
  start: Point2
  end: Point2
  /** The section runs up to the trunk's own rows. */
  last: boolean
  /** The caption's end for the last section, from the circuit's own rule (it also clears the lowest row). */
  lastBaseEnd: Point2
  /** Height of the first row above the top device (the lowest row, or the crossbar in columns). */
  firstRowY?: number
}): Pick<WireSegment, 'wireLabelEndPoint' | 'wireLabelBaseEndPoint'> {
  const { start, end, last, lastBaseEnd, firstRowY } = input
  const base = last
    ? lastBaseEnd
    : { x: start.x, y: Math.min(start.y, Math.max(end.y, start.y - CIRCUIT_WIRE_LABEL_BASE_SPAN)) }
  const routeEnds = last && firstRowY !== undefined && firstRowY < start.y && firstRowY > end.y
  return { ...(routeEnds ? { wireLabelEndPoint: { x: start.x, y: firstRowY } } : {}), wireLabelBaseEndPoint: base }
}

/** The lowest of the trunk's own rows (the first one above its top device), or undefined without rows. */
export function getFirstTrunkRowY(ownRows: readonly { bounds: { y: number; height: number } }[]): number | undefined {
  return ownRows.length > 0 ? Math.max(...ownRows.map((row) => row.bounds.y + row.bounds.height / 2)) : undefined
}
