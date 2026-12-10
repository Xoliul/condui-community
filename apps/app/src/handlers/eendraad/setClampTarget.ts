import { liveProjectSession, runProjectCommand } from '@/stores/liveProjectCommandSession'
import { useProjectStore } from '@/stores/projectStore'
import { findClampMeterProps, removeClampCoilInvocations } from '@/lib/eendraad/clampMeterTargets'
import { CommandError } from '@/lib/commands/project/types'
import { logger } from '@/lib/logger'
import type { ClampTarget } from '@/types/energyMeter'

export function setClampTarget(meterId: string, target: ClampTarget | null, label: string, coil?: number): void {
  runProjectCommand('electrical.setClampTarget', { meterId, target, ...(coil === undefined ? {} : { coil }) }, { label })
}

export function setClampCoils(meterId: string, coils: number, label: string): void {
  runProjectCommand('electrical.setClampCoils', { meterId, coils }, { label })
}

/** Removes one coil of a meter in one undo step; the last coil only comes off its cable. */
export function removeClampCoil(meterId: string, coil: number, label: string): void {
  const project = useProjectStore.getState().currentProject
  if (!project) return
  try {
    liveProjectSession.execute(removeClampCoilInvocations(meterId, findClampMeterProps(project, meterId), coil), { label })
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    logger.warn('[ProjectCommand] rejected', { id: 'removeClampCoil', code: error.code, message: error.message })
  }
}
