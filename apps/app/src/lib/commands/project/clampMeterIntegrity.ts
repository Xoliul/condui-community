import type { ProjectV2 } from '@/types/projectV2'
import { getMisplacedClampMeterIds } from '@/lib/eendraad/clampMeter'
import { CommandError } from './types'

export const CLAMP_METER_TERMINAL_MESSAGE = 'Nothing can come after a clamp meter.'

/**
 * No command may feed anything through a clamp meter, however it placed, moved or copied things.
 * A saved project that already has such a meter is left alone; only a new case is refused.
 */
export function assertNoNewClampMeterViolations(base: ProjectV2, next: ProjectV2): void {
  const found = getMisplacedClampMeterIds(next)
  if (found.length === 0) return
  const before = new Set(getMisplacedClampMeterIds(base))
  if (found.some((id) => !before.has(id)))
    throw new CommandError('check_failed', CLAMP_METER_TERMINAL_MESSAGE, { reason: 'clamp_meter_terminal' })
}
