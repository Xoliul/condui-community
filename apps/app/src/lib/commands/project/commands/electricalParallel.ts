import { z } from 'zod'
import { defineProjectCommand } from '../types'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { canEditOneWireForks, isInDomoticaRow } from '@/lib/eendraad/oneWireForkProject'
import { initializeBranchesIfNeeded } from '@/lib/layout/endpointChains'
import { syncSequentialEndpointBranchLabelsToCircuit } from '@/lib/eendraad/automaticEndpointBranchNaming'
import { canLinkParallel, linkParallel, type ParallelLinkRefusal } from '@/lib/eendraad/parallelSwitching'
import { PROJECT_V2_PARALLEL_SCHEMA_VERSION, type ProjectV2 } from '@/types/projectV2'
import { raiseSchemaVersion } from '@/lib/projectV2/projectSchemaVersion'
import type { Circuit } from '@/types/schema'

/**
 * Contacts in parallel (OR) in the one-wire. Design: apps/app/docs/context/future/onewire-parallel-switching.md.
 * Not in the editor or the MCP yet: layout still draws a leg as a root row.
 */

function circuitOf(project: ProjectV2, endpointId: string): Circuit | undefined {
  return [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)
    .find((circuit) => circuit.endpoints.some((endpoint) => endpoint.id === endpointId))
}

const REFUSALS: Record<ParallelLinkRefusal, string> = {
  'no-branches': 'This circuit has no rows to link',
  'unknown-endpoint': 'Endpoint not found',
  'different-circuit': 'Contacts in parallel must be in the same circuit; use a control link across circuits',
  'not-a-contact': 'Only switches, pushbuttons and detectors go in parallel',
  'source-not-first': 'Something before this contact is in series with it',
  'target-downstream': 'This would loop back into its own feed',
  'nested-leg': 'This contact is already in a parallel group',
  'source-hosts-leg': 'Other contacts are already in parallel with this one',
  'no-contact-before-target': 'No switch directly in front of this load',
  'not-ac-final-branch': 'Only rows of an ordinary AC final circuit can be linked',
  'source-on-riser': 'This would empty a riser; move or remove the riser first',
  'overlapping-run': 'This overlaps an existing parallel group',
}

const withBranches = (circuit: Circuit): Circuit => ({ ...circuit, branches: initializeBranchesIfNeeded(circuit) })

export const electricalLinkParallel = defineProjectCommand({
  id: 'electrical.linkParallel', version: 1,
  input: z.strictObject({
    sourceEndpointId: z.string().min(1).describe('The contact to put in parallel: a switch, pushbutton or detector that is first in its row.'),
    targetEndpointId: z.string().min(1).describe('A contact in the same circuit, or a load: then the contact directly in front of that load.'),
  }),
  check(project, input) {
    const circuit = circuitOf(project, input.sourceEndpointId)
    if (!circuit) return { ok: false, code: 'endpoint_not_found', message: 'Contact not found' }
    if (!circuit.endpoints.some((endpoint) => endpoint.id === input.targetEndpointId))
      return { ok: false, code: 'different_circuit', message: REFUSALS['different-circuit'] }
    if (!canEditOneWireForks(circuit) || isInDomoticaRow(circuit, input.sourceEndpointId) || isInDomoticaRow(circuit, input.targetEndpointId))
      return { ok: false, code: 'not_ac_final_branch', message: REFUSALS['not-ac-final-branch'] }
    const result = canLinkParallel(withBranches(circuit), input.sourceEndpointId, input.targetEndpointId)
    return result.ok ? { ok: true } : { ok: false, code: result.reason.replaceAll('-', '_'), message: REFUSALS[result.reason] }
  },
  apply(project, input, env) {
    const circuit = circuitOf(project, input.sourceEndpointId)!
    const result = linkParallel(withBranches(circuit), input.sourceEndpointId, input.targetEndpointId, { newBranchId: env.newId })
    if (!result.ok) throw new Error(result.reason)
    circuit.branches = result.circuit.branches
    if (result.circuit.trunkDevices) circuit.trunkDevices = result.circuit.trunkDevices
    syncSequentialEndpointBranchLabelsToCircuit(circuit)
    raiseSchemaVersion(project, PROJECT_V2_PARALLEL_SCHEMA_VERSION)
    return { created: [], changed: [{ kind: 'circuit', id: circuit.id }], removed: [], select: [{ kind: 'endpoint', id: input.sourceEndpointId }] }
  },
})

export const electricalUnlinkParallel = defineProjectCommand({
  id: 'electrical.unlinkParallel', version: 1,
  input: z.strictObject({
    endpointId: z.string().min(1).describe('A contact in a parallel leg. Its leg becomes an ordinary row at the end of the circuit.'),
  }),
  check(project, input) {
    const leg = circuitOf(project, input.endpointId)?.branches?.find((branch) => branch.endpointIds.includes(input.endpointId))
    return leg?.parallelTo ? { ok: true } : { ok: false, code: 'not_parallel', message: 'This contact is not in parallel with another' }
  },
  apply(project, input) {
    const circuit = circuitOf(project, input.endpointId)!
    const branches = circuit.branches!
    const leg = branches.find((branch) => branch.endpointIds.includes(input.endpointId))!
    delete leg.parallelTo
    circuit.branches = [...branches.filter((branch) => branch !== leg), leg]
    syncSequentialEndpointBranchLabelsToCircuit(circuit)
    return { created: [], changed: [{ kind: 'circuit', id: circuit.id }], removed: [], select: [{ kind: 'endpoint', id: input.endpointId }] }
  },
})
