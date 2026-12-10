import type { Point } from '@/types/ui'

/** How long the red mark of a refused plan drop stays on the canvas. */
export const REFUSED_PLAN_DROP_FLASH_MS = 600

export type RefusedPlanDropFlash = { pos: Point; key: number }

/** A new flash replaces a running one; the key restarts the mark's animation. */
export function nextRefusedPlanDropFlash(
  previous: RefusedPlanDropFlash | null,
  pos: Point
): RefusedPlanDropFlash {
  return { pos: { x: pos.x, y: pos.y }, key: (previous?.key ?? 0) + 1 }
}
