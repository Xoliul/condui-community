import { useMemo } from 'react'
import type { Floor } from '@/types/schema'
import { useViewportUIStore as useUIStore } from '@/components/viewport/ViewportUIStore'
import { isPositiveFinite, resolveFloorPxPerMeter } from '@/lib/plan/planScale'
import {
  DEFAULT_SYMBOL_SIZE_CM,
  PLAN_SYMBOL_FALLBACK_PX,
} from '@/constants/planConstants'
import { resolveSitplanSymbolSizeCm, sitplanLabelFontSizePx } from '@/lib/plan/sitplanSymbolMetrics'

/**
 * Calculate pixels per meter from floor scale.
 *
 * Shared helper so all plan scale consumers stay in sync.
 */
export function calculatePxPerMeter(floor: Floor | null): number | null {
  return resolveFloorPxPerMeter(floor)
}

/**
 * Hook to calculate scale-related values for plan canvas.
 * Symbol size comes from the active floor when set (export/import), else the visibility
 * panel / persisted UI default (default 20 cm).
 */
export function usePlanScale(activeFloor: Floor | null, previewPxPerMeter?: number | null) {
  const pxPerMeter = useMemo(
    () => isPositiveFinite(previewPxPerMeter) ? previewPxPerMeter : calculatePxPerMeter(activeFloor),
    [activeFloor, previewPxPerMeter]
  )
  const symbolSizeCm = useMemo(() => resolveSitplanSymbolSizeCm(activeFloor), [activeFloor])
  const planGridSize = useUIStore((s) => s.planView.gridSize)

  const baseSymbolSizePx = useMemo(
    () => {
      // When a real floor scale is known, derive symbol size directly from pxPerMeter.
      if (pxPerMeter != null) {
        return (symbolSizeCm / 100) * pxPerMeter
      }

      // No calibrated scale: tie symbol size robustly to the plan grid so their
      // physical ratio stays correct across projects.
      //
      // Semantics:
      // - Grid slider is expressed in centimeters (e.g. 25 = 25 cm).
      // - When there is no scale, grid world units map 1:1 to screen pixels,
      //   so planView.gridSize is both the numeric cm value and the pixel spacing.
      //
      // We therefore choose:
      //   symbol_px / grid_px  =  symbol_cm / grid_cm
      //   ⇒ symbol_px = grid_px * (symbol_cm / grid_cm)
      //
      // This makes a 20 cm symbol exactly 0.8 of a 25 cm grid cell even on
      // uncalibrated floors.
      if (!Number.isFinite(planGridSize) || planGridSize <= 0) {
        // Fallback: preserve previous behaviour if grid size is somehow invalid.
        return PLAN_SYMBOL_FALLBACK_PX * (symbolSizeCm / DEFAULT_SYMBOL_SIZE_CM)
      }

      const gridStepPx = planGridSize
      const gridStepCm = planGridSize
      const symbolToGridRatio = symbolSizeCm / gridStepCm
      return gridStepPx * symbolToGridRatio
    },
    [pxPerMeter, symbolSizeCm, planGridSize]
  )

  const planLabelFontSize = useMemo(
    () => sitplanLabelFontSizePx(
      baseSymbolSizePx,
      symbolSizeCm,
    ),
    [baseSymbolSizePx, symbolSizeCm]
  )

  return {
    pxPerMeter,
    baseSymbolSizePx,
    planLabelFontSize,
  }
}
