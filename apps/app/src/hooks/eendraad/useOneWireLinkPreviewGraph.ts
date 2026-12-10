import { useMemo } from 'react'
import { useProjectStore } from '@/stores/projectStore'
import { useUIStore, type UIState } from '@/stores/uiStore'
import type { BottomUpLayoutResult } from '@/lib/layout/bottomUpLayout'
import { simulateOneWireLinkOnProject } from '@/lib/layout/oneWireLinkPreview'
import type { ProjectV2 } from '@/types/projectV2'
import { buildPreviewGraphFromChangeSet, type EendraadPreviewGraph } from './useEendraadPreviewGraph'

export interface OneWireLinkPreview {
  graph: EendraadPreviewGraph
  /** The endpoints the link moves: the dragged contact and its target. */
  linkedEndpointIds: string[]
}

interface Cached {
  project: ProjectV2 | null
  layout: BottomUpLayoutResult | null
  overrides: UIState['eendraadLayoutOverrides']
  sourceId: string
  targetId: string
  preview: OneWireLinkPreview | null
}

// One simulation serves every frame's layer; it lives here, never in the canvas layout caches.
let cached: Cached | null = null

/** Simulate the link once per hovered target; layers of other frames reuse the result. */
export function getOneWireLinkPreview(
  project: ProjectV2 | null, sourceId: string, targetId: string,
  layout: BottomUpLayoutResult | null, overrides: UIState['eendraadLayoutOverrides'],
): OneWireLinkPreview | null {
  if (cached && cached.project === project && cached.layout === layout && cached.overrides === overrides &&
    cached.sourceId === sourceId && cached.targetId === targetId) return cached.preview
  const sim = project ? simulateOneWireLinkOnProject(project, sourceId, targetId) : null
  const graph = sim ? buildPreviewGraphFromChangeSet(sim, layout, overrides) : null
  const preview = sim && graph ? { graph, linkedEndpointIds: sim.linkedEndpointIds } : null
  cached = { project, layout, overrides, sourceId, targetId, preview }
  return preview
}

/**
 * The result of the link the pointer is over, or null when nothing is hovered or the link has no result preview
 * (not a parallel link, or refused). It only changes with the hovered target, never with the pointer position.
 */
export function useOneWireLinkPreview(
  sourceId: string | null | undefined, targetId: string | null | undefined, layout: BottomUpLayoutResult | null,
): OneWireLinkPreview | null {
  const project = useProjectStore((state) => state.currentProject)
  const overrides = useUIStore((state) => state.eendraadLayoutOverrides)
  return useMemo(
    () => (sourceId && targetId ? getOneWireLinkPreview(project, sourceId, targetId, layout, overrides) : null),
    [project, sourceId, targetId, layout, overrides],
  )
}
