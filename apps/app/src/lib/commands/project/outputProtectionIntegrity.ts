import type { ProjectV2 } from '@/types/projectV2'
import type { Circuit, Endpoint } from '@/types/schema'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import {
  DOMOTICA_OUTPUT_PROTECTION_LOOSE_MESSAGE,
  isDomoticaOutputProtection,
} from '@/lib/eendraad/domoticaOutputProtection'
import { getFedProtections, validateFedAnchor } from '@/lib/eendraad/fedChildCircuit'
import { CommandError } from './types'

/** A fuse or breaker whose module is gone, or that never had one: it has no output to protect. */
function getLooseOutputProtectionIds(circuit: Circuit): string[] {
  const modules = new Set(circuit.endpoints.filter((endpoint) => endpoint.symbol === 'domotica').map((endpoint) => endpoint.id))
  return circuit.endpoints
    .filter((endpoint: Endpoint) => isDomoticaOutputProtection(endpoint) && !modules.has(endpoint.domoticaChildProps?.parentEndpointId ?? ''))
    .map((endpoint) => endpoint.id)
}

/**
 * A fuse or breaker (`protectionProps`) exists only on a domotica output: no command may leave one
 * without its module, however it copied, moved or removed things. A saved project that already
 * has one is left alone; only a new one is refused.
 */
export function assertNoNewLooseOutputProtections(base: ProjectV2, next: ProjectV2): void {
  const old = new Map(
    [...walkPanels(getProjectElectricalPanels(base))].flatMap(collectCircuits).map((circuit) => [circuit.id, circuit])
  )
  for (const circuit of [...walkPanels(getProjectElectricalPanels(next))].flatMap(collectCircuits)) {
    const previous = old.get(circuit.id)
    if (circuit === previous) continue
    const before = new Set(previous ? getLooseOutputProtectionIds(previous) : [])
    if (getLooseOutputProtectionIds(circuit).some((id) => !before.has(id)))
      throw new CommandError('check_failed', DOMOTICA_OUTPUT_PROTECTION_LOOSE_MESSAGE, { reason: 'output_protection_only' })
  }
}

export const FED_ANCHOR_DANGLING_MESSAGE =
  'A circuit fed from a module output needs its horizontal module and an output of its own.'

/**
 * A protection with `feedFrom` hangs on a real output: the circuit and module exist, the module is drawn
 * horizontal, the output is one of its outputs and no second head claims it. Refuses a change that leaves a new
 * head without that; a saved project that already has one is left alone (same head, same problem).
 */
export function assertNoNewDanglingFedAnchors(base: ProjectV2, next: ProjectV2): void {
  const heads = getFedProtections(next)
  if (heads.length === 0) return
  const before = new Map(
    getFedProtections(base).flatMap(({ protection }) => {
      const validation = validateFedAnchor(base, protection)
      return validation.ok ? [] : [[protection.id, validation.problem] as const]
    })
  )
  for (const { protection } of heads) {
    const validation = validateFedAnchor(next, protection)
    if (!validation.ok && before.get(protection.id) !== validation.problem)
      throw new CommandError('check_failed', FED_ANCHOR_DANGLING_MESSAGE, { reason: `fed_anchor_${validation.problem}` })
  }
}
