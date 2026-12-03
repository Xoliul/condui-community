import { getProjectElectricalInstallation } from '@/lib/projectV2/electrical'
import { useProjectStore } from '@/stores/projectStore'

export function useInstallationCountry(): string | undefined {
  return useProjectStore((state) =>
    state.currentProject ? getProjectElectricalInstallation(state.currentProject)?.address.country : undefined
  )
}
