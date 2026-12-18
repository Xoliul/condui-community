import { usePlanRenderProject } from '@/hooks/plan/usePlanRenderProject'
import { useMemo } from 'react'
import { cableRouteIndexFor, type CableRouteIndex } from '@/lib/cableRouting/cableRouteIndex'

export { cableRouteIndexFor, type CableRouteIndex }

/** Plan-based cable route estimates for the open project; `undefined` when `enabled` is false. */
export function useCableRouteEstimation(enabled = true): CableRouteIndex | undefined {
  const project = usePlanRenderProject()
  return useMemo(
    () => (enabled && project ? cableRouteIndexFor(project) : undefined),
    [enabled, project]
  )
}
