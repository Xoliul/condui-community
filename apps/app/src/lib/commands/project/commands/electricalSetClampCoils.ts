import { z } from 'zod'
import { MAX_CLAMP_COILS, findClampMeterOwner, getClampTargets } from '@/lib/eendraad/clampMeterTargets'
import { getEditableProjectElectricalPanels, getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { CommandError, defineProjectCommand } from '../types'

const inputSchema = z.strictObject({
  meterId: z.string().min(1).describe('A clamp energy meter (energyMeterProps.connection = "clamp").'),
  coils: z.number().int().min(1).max(MAX_CLAMP_COILS).describe('How many coils the meter reads. Fewer coils take the last ones off their cables.'),
})

export const electricalSetClampCoils = defineProjectCommand({
  id: 'electrical.setClampCoils',
  version: 1,
  input: inputSchema,
  check(project, input) {
    if (!findClampMeterOwner(getProjectElectricalPanels(project), input.meterId))
      return { ok: false, code: 'not_a_clamp_meter', message: 'This is not a clamp meter.' }
    return { ok: true }
  },
  apply(draft, input) {
    const owner = findClampMeterOwner(getEditableProjectElectricalPanels(draft), input.meterId)
    if (!owner) throw new CommandError('check_failed', 'This is not a clamp meter.', { reason: 'not_a_clamp_meter' })
    const props = owner.meter.energyMeterProps!
    if ((props.clampCoils ?? 1) === input.coils) return { created: [], changed: [], removed: [] }
    if (input.coils === 1) delete props.clampCoils
    else props.clampCoils = input.coils
    const targets = getClampTargets(props)
    if (targets.length > input.coils) {
      const kept = targets.slice(0, input.coils)
      while (kept.length && !kept[kept.length - 1]) kept.pop()
      delete props.clampTarget
      if (kept.length) props.clampTargets = kept
      else delete props.clampTargets
    }
    return { created: [], changed: [{ kind: owner.kind, id: input.meterId }], removed: [] }
  },
})
