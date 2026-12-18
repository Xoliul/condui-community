/**
 * Project-level display mask for the one-wire (prototype). `installation.oneWireHiddenCaptions`
 * hides a kind of caption on every circuit wire without touching the per-circuit choices, so the
 * canvas, exports and previews all show the same result and removing the mask restores them.
 */
import { isSupplyWireSegmentForLabel } from '@/lib/wireLabelVisibility'
import type { Installation, WireSegment } from '@/types/schema'

export const ONE_WIRE_CAPTION_KINDS = ['cableSpec', 'fireClass', 'cableLength', 'phase', 'conductorColours'] as const
export type OneWireCaptionKind = (typeof ONE_WIRE_CAPTION_KINDS)[number]

/** Circuit wires only: supply and earthing wires keep their own settings (sub-panel feeders are circuits). */
function isMaskedSegment(segment: WireSegment): boolean {
  if (!segment.circuitId || segment.trunkContinuation || segment.supplyMergedIntoBusDrop) {
    return false
  }
  return !isSupplyWireSegmentForLabel(segment) || segment.isSubPanelSupply === true
}

/** Hides the masked captions on the derived segments in place and returns them. */
export function applyOneWireCaptionMask(
  segments: WireSegment[],
  installation: Pick<Installation, 'oneWireHiddenCaptions'> | undefined
): WireSegment[] {
  const hidden = installation?.oneWireHiddenCaptions
  if (!hidden?.length) return segments
  for (const segment of segments) {
    // Phases off means no phase label anywhere: feeders, bus stubs and forced labels included.
    if (hidden.includes('phase')) {
      segment.showPhaseLabel = false
      segment.forcePhaseLabel = false
    }
    if (!isMaskedSegment(segment)) continue
    if (hidden.includes('cableSpec')) segment.hideWireLabel = true
    if (hidden.includes('fireClass')) segment.showFireClassLabel = false
    if (hidden.includes('cableLength')) segment.showWireLengthLabel = false
    if (hidden.includes('conductorColours')) delete segment.conductorColours
  }
  return segments
}
