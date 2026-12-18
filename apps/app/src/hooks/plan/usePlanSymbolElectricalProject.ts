import { usePlanRenderElectrical } from '@/hooks/plan/usePlanRenderProject'
import { useMemo } from 'react'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'

/** Board/junction symbol lookups do not depend on floor-plan drawing geometry. */
export function usePlanSymbolElectricalProject(
  enabled: boolean
): ProjectWithOptionalV2Electrical | null {
  const electrical = usePlanRenderElectrical(enabled)
  return useMemo(() => (electrical ? { disciplines: { electrical } } : null), [electrical])
}
