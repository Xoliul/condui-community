import type { PlanWireRoute } from '@/types/schema'

/** A drawn wire that feeds a point: one per point, except lighting control (a light may have several switches). */
function feedTargetKey(route: PlanWireRoute): string | null {
  if (route.source !== 'manual' || route.kind === 'lighting-control' || route.riser || route.riserExit) return null
  if (!route.to.placementId) return null
  return `${route.floorId}|${route.circuitId}|${route.to.placementId}`
}

/** True when `next` is drawn into the same point as `route` and so supersedes it. */
export function planWireSupersedesFeed(next: PlanWireRoute, route: PlanWireRoute): boolean {
  const key = feedTargetKey(next)
  return next.id !== route.id && key !== null && key === feedTargetKey(route)
}

/**
 * A point is fed by one drawn wire. When stored routes hold several into the same point, the
 * most recently stored one stays; the others are removed.
 */
export function keepOneDrawnFeedPerPoint(routes: PlanWireRoute[]): PlanWireRoute[] {
  const last = new Map<string, string>()
  for (const route of routes) {
    const key = feedTargetKey(route)
    if (key) last.set(key, route.id)
  }
  return routes.filter((route) => {
    const key = feedTargetKey(route)
    return !key || last.get(key) === route.id
  })
}
