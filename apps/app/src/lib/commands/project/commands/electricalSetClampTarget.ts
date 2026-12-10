import { z } from 'zod'
import { MAX_CLAMP_COILS, findClampMeterOwner, getClampTargets } from '@/lib/eendraad/clampMeterTargets'
import { getEditableProjectElectricalPanels, getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { CommandError, defineProjectCommand } from '../types'

const inputSchema = z.strictObject({
  meterId: z.string().min(1).describe('A clamp energy meter (energyMeterProps.connection = "clamp").'),
  coil: z.number().int().min(0).max(MAX_CLAMP_COILS - 1).optional().describe('Which coil, from 0; default 0. Omit with target null to take every coil off.'),
  target: z
    .strictObject({
      anchors: z.array(z.string().min(1)).min(1).describe(
        'Wire anchor keys of the cable to clamp, on the same board. The cable feeding a device is ' +
        '"circuit:<circuitId>:into:endpoint:<endpointId>:AC" (or "into:trunk-device:<deviceId>:AC"); ' +
        'the input of a breaker is "panel:<panelId>:into:protection:<protectionId>:AC". get_cable_estimates lists anchors.'
      ),
      at: z.number().min(0).max(1).default(0.5).describe('Position of the coil along that cable, 0 to 1.'),
      conductor: z.enum(['L', 'L1', 'L2', 'L3', 'N', 'DC+', 'DC-']).optional().describe(
        'The conductor the coil goes round, written beside it: a phase or N on an AC cable, DC+ or DC- on a DC cable.'
      ),
    })
    .nullable()
    .describe('null takes the coil off its cable.'),
})

export const electricalSetClampTarget = defineProjectCommand({
  id: 'electrical.setClampTarget',
  version: 1,
  input: inputSchema,
  check(project, input) {
    const owner = findClampMeterOwner(getProjectElectricalPanels(project), input.meterId)
    if (!owner) return { ok: false, code: 'not_a_clamp_meter', message: 'This is not a clamp meter.' }
    if (input.target && !owner.reaches(input.target.anchors))
      return { ok: false, code: 'other_board', message: 'The clamp can only measure a cable on its own board.' }
    return { ok: true }
  },
  apply(draft, input) {
    const owner = findClampMeterOwner(getEditableProjectElectricalPanels(draft), input.meterId)
    if (!owner) throw new CommandError('check_failed', 'This is not a clamp meter.', { reason: 'not_a_clamp_meter' })
    const props = owner.meter.energyMeterProps!
    const coil = input.coil ?? (input.target ? 0 : undefined)
    if (coil !== undefined && coil >= (props.clampCoils ?? 1))
      throw new CommandError('invalid_input', 'This meter has fewer coils.', { reason: 'no_such_coil' })
    const before = JSON.stringify([props.clampTargets, props.clampTarget])
    const targets = getClampTargets(props)
    if (coil !== undefined) {
      while (targets.length <= coil) targets.push(null)
      targets[coil] = input.target
        ? {
            anchors: [...input.target.anchors].sort(),
            at: input.target.at,
            ...(input.target.conductor ? { conductor: input.target.conductor } : {}),
          }
        : null
    } else targets.length = 0
    while (targets.length && !targets[targets.length - 1]) targets.pop()
    delete props.clampTarget
    if (targets.length) props.clampTargets = targets
    else delete props.clampTargets
    if (JSON.stringify([props.clampTargets, props.clampTarget]) === before) return { created: [], changed: [], removed: [] }
    return { created: [], changed: [{ kind: owner.kind, id: input.meterId }], removed: [] }
  },
})
