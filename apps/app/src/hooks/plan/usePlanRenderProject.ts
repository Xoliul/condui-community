import { getPlanRenderProjectRevision } from '@/lib/plan/planRenderRevision'
import { useProjectStore } from '@/stores/projectStore'
import type { ProjectV2 } from '@/types/projectV2'

/** The open project for drawing the floor plan; unchanged when only one-wire labels are switched. */
export function usePlanRenderProject(): ProjectV2 | null {
  return useProjectStore((state) =>
    state.currentProject ? getPlanRenderProjectRevision(state.currentProject) : null)
}

/** Its electrical part only, so wall drawing and other plan edits do not wake the subscriber. */
export function usePlanRenderElectrical(enabled = true): ProjectV2['disciplines']['electrical'] | null {
  return useProjectStore((state) =>
    enabled && state.currentProject
      ? getPlanRenderProjectRevision(state.currentProject).disciplines.electrical
      : null)
}
