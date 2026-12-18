import { applyOneWireCaptionMask } from '@/lib/eendraad/oneWireCaptionMask'
import { deriveSeedConductors } from '@/lib/projectV2/wireRunSeed'
import { findWireRunForAnchor } from '@/lib/projectV2/wireRuns'
import type { WireRun } from '@/types/projectV2'
import type { Installation, Panel, WireSegment } from '@/types/schema'
import type { WireConductorColour } from '@/types/wireSegmentDerived'
import { stampConductorColours } from './conductorColourStamp'

/** Colours per drawn piece id; `null` is a piece that shows none. */
export type ConductorColourPreview = ReadonlyMap<string, readonly WireConductorColour[] | null>

/**
 * What the drawn pieces of one cable show once its core colours are switched on or off, without
 * deriving the diagram again. The stamp itself decides, so it cannot differ from the drawing that
 * follows; only the room the layout makes for the dots is still missing.
 */
export function previewConductorColours({
  segments,
  anchors,
  shown,
  runs,
  panels,
  installation,
}: {
  /** The pieces on screen. They are not modified. */
  segments: readonly WireSegment[]
  /** Connections the switch applies to: the wire, and those sharing its stem. */
  anchors: readonly string[]
  shown: boolean
  runs: readonly WireRun[]
  panels: readonly Panel[]
  installation?: Installation
}): ConductorColourPreview {
  const switched = new Set(anchors)
  const pieces = segments
    .filter((segment) => (segment.wireAnchor ? [segment.wireAnchor] : segment.wireAnchors ?? []).some((anchor) => switched.has(anchor)))
    .map((segment) => ({ ...segment }))
  if (!pieces.length) return new Map()
  const switchedRuns = anchors.map((anchor): WireRun => {
    const run = findWireRunForAnchor(runs, anchor)
    const labels = { ...run?.labels, showConductorColours: shown }
    if (run) return { ...run, members: [anchor], labels }
    const cable = pieces.find((piece) => piece.wireAnchor === anchor || piece.wireAnchors?.includes(anchor))?.cable ?? pieces[0]!.cable
    return { id: `preview:${anchor}`, members: [anchor], cable, conductors: deriveSeedConductors(cable), labels }
  })
  // The first run that holds an anchor wins.
  stampConductorColours(pieces, [...switchedRuns, ...runs], panels, installation)
  applyOneWireCaptionMask(pieces, installation)
  return new Map(pieces.map((piece) => [piece.id, piece.conductorColours ?? null]))
}
