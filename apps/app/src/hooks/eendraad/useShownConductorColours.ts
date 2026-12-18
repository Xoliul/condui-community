import { useEffect } from 'react'
import { useConductorColourPreviewStore } from '@/stores/conductorColourPreviewStore'
import type { WireSegment } from '@/types/schema'

/** Core colours to draw on a piece: its own, or those of a switch the diagram has yet to follow. */
export function useShownConductorColours(segment: WireSegment): WireSegment['conductorColours'] {
  const preview = useConductorColourPreviewStore((state) => state.pieces.get(segment.id))
  const own = segment.conductorColours
  useEffect(() => {
    useConductorColourPreviewStore.getState().settle(segment.id)
  }, [segment.id, own])
  return preview === undefined ? own : preview ? [...preview] : undefined
}
