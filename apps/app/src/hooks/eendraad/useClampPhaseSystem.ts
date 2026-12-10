import { getProjectElectricalInstallation } from '@/lib/projectV2/electrical'
import { useProjectStore } from '@/stores/projectStore'
import type { Installation } from '@/types/schema'

type VoltageSystem = Installation['nominalVoltage']['system']

/** The installation's voltage system, which decides which conductors a clamp coil can measure. */
export function useClampPhaseSystem(): VoltageSystem | undefined {
  return useProjectStore((state) =>
    state.currentProject ? getProjectElectricalInstallation(state.currentProject)?.nominalVoltage?.system : undefined
  )
}
