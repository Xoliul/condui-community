import { useProjectStore } from '@/stores/projectStore'
import { useWallScanStore } from '@/stores/wallScanStore'

/** Plan image opacity (percent) while a wall scan runs or awaits a decision; otherwise null. */
export function useWallScanBackdropOpacity(): number | null {
  const projectId = useProjectStore((state) => state.currentProject?.project.id ?? null)
  const status = useWallScanStore((state) => state.status)
  const scanProjectId = useWallScanStore((state) => state.projectId)
  const pending = status === 'scanning' || status === 'ready' || status === 'keeping'
  return pending && scanProjectId !== null && scanProjectId === projectId ? 50 : null
}
