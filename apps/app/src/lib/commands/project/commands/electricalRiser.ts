import { z } from 'zod'
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import { CommandError, defineProjectCommand } from '../types'
import type { CommandCheck } from '../types'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { canEditOneWireRisers, hasRiserTrunkContent, getMaxStem, normalizeCircuitStems } from '@/lib/eendraad/oneWireRisers'
import { initializeBranchesIfNeeded } from '@/lib/layout/endpointChains'
import { syncSequentialEndpointBranchLabelsToCircuit } from '@/lib/eendraad/automaticEndpointBranchNaming'
import { getTrunkDeviceStem } from '@/lib/eendraad/trunkDeviceStems'
import { isRiserConverterDevice } from '@/lib/eendraad/oneWireRiserDevices'
import { getConverterStem } from '@/lib/eendraad/stemConverters'
import { planJoinRisers, rehomeDevicesForNewRiser } from '@/lib/eendraad/riserDeviceRehoming'
import { deleteTrunkDeviceInProject } from '@/lib/eendraad/deviceDeletion'
import { cloneValue } from '@/utils/cloneValue'
import { PROJECT_V2_RISER_SCHEMA_VERSION } from '@/types/projectV2'
import { raiseSchemaVersion } from '@/lib/projectV2/projectSchemaVersion'
import type { ProjectV2 } from '@/types/projectV2'
import type { Branch, Circuit } from '@/types/schema'

function findCircuit(project: ProjectV2, circuitId: string): Circuit | undefined {
  return [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits).find((item) => item.id === circuitId)
}

const circuitId = z.string().min(1).describe('The circuit (an ordinary final AC circuit without sub-circuits, nested protections or inline protections, with at most one converter per riser; energy meters, terminal strips, junction boxes and panels, trunk switches and relays are fine, on the shared part, between the rows of the trunk or on a riser).')

/** Pure edit shared by the check (on a copy) and apply. Returns a failure code or null. */
function buildRiser(circuit: Circuit, branchIds: readonly string[] | undefined, newId: () => string): CommandCheck | null {
  const branches: Branch[] = initializeBranchesIfNeeded(circuit).map((branch) => ({ ...branch, endpointIds: [...branch.endpointIds] }))
  const next = getMaxStem(circuit) + 1
  if (!hasRiserTrunkContent(circuit) && !branches.some((branch) => isOneWireRootRow(branch) && (branch.stem ?? 0) === 0 && branch.endpointIds.length))
    return { ok: false, code: 'riser_needs_trunk', message: 'A riser needs content on the trunk first' }
  if (branchIds?.length) {
    const wanted = new Set(branchIds)
    const roots = branches.filter((branch) => wanted.has(branch.id))
    if (roots.length !== wanted.size || roots.some((branch) => !isOneWireRootRow(branch)))
      return { ok: false, code: 'branch_not_found', message: 'Only root branches of this circuit can move to a riser' }
    if (!branches.some((branch) => isOneWireRootRow(branch) && !wanted.has(branch.id) && (branch.stem ?? 0) === 0 && branch.endpointIds.length))
      return { ok: false, code: 'would_empty_trunk', message: 'At least one row must stay on the trunk' }
    const converterStems = new Set((circuit.trunkDevices ?? []).filter(isRiserConverterDevice).map(getConverterStem))
    if (roots.some((branch) => converterStems.has(branch.stem ?? 0)))
      return { ok: false, code: 'converter_rows', message: 'The rows of a converter are its DC outputs and cannot move to a riser' }
    const blocked = rehomeDevicesForNewRiser(circuit.trunkDevices, branches, wanted, next) // devices fed only by the moved rows go along
    if (blocked) return blocked
    for (const branch of roots) branch.stem = next
    circuit.branches = branches
  } else {
    circuit.branches = [...branches, { id: newId(), label: '', endpointIds: [], keepEmpty: true, stem: next }]
  }
  normalizeCircuitStems(circuit)
  syncSequentialEndpointBranchLabelsToCircuit(circuit)
  return null
}

export const electricalCreateRiser = defineProjectCommand({
  id: 'electrical.createRiser', version: 1,
  input: z.strictObject({
    circuitId,
    branchIds: z.array(z.string().min(1)).min(1).optional()
      .describe('Root branch ids (with their fork legs) to move onto the new riser. Omit to create an empty riser that symbols can be placed on afterwards.'),
  }),
  check(project, input) {
    const circuit = findCircuit(project, input.circuitId)
    if (!circuit) return { ok: false, code: 'circuit_not_found', message: 'Circuit not found' }
    if (!canEditOneWireRisers(circuit))
      return { ok: false, code: 'unsupported_riser', message: 'Risers need an ordinary AC final circuit without inline protections, changeovers or nested protections' }
    const preview = cloneValue(circuit)
    const failure = buildRiser(preview, input.branchIds, () => 'preview-riser')
    if (failure) return failure
    return canEditOneWireRisers(preview) ? { ok: true } : { ok: false, code: 'unsupported_riser', message: 'These rows cannot move to a riser' }
  },
  apply(project, input, env) {
    const circuit = findCircuit(project, input.circuitId)!
    buildRiser(circuit, input.branchIds, env.newId)
    raiseSchemaVersion(project, PROJECT_V2_RISER_SCHEMA_VERSION)
    return { created: [], changed: [{ kind: 'circuit', id: circuit.id }], removed: [] }
  },
})

export const electricalJoinRisers = defineProjectCommand({
  id: 'electrical.joinRisers', version: 1,
  input: z.strictObject({ circuitId }),
  check(project, input) {
    const circuit = findCircuit(project, input.circuitId)
    if (!circuit) return { ok: false, code: 'circuit_not_found', message: 'Circuit not found' }
    if (!circuit.branches?.some((branch) => isOneWireRootRow(branch) && (branch.stem ?? 0) > 0)) return { ok: false, code: 'no_risers', message: 'This circuit has no risers' }
    const plan = planJoinRisers(circuit)
    return plan.ok ? { ok: true } : plan
  },
  apply(project, input) {
    const circuit = findCircuit(project, input.circuitId)!
    // Empty risers vanish with their devices; every other riser row joins the single trunk in drawing order, its devices with it.
    const plan = planJoinRisers(circuit)
    if (!plan.ok) throw new CommandError('check_failed', plan.message, { reason: plan.code })
    circuit.branches = plan.branches
    for (const gone of (circuit.trunkDevices ?? []).filter((device) => !plan.devices.some((kept) => kept.id === device.id))) deleteTrunkDeviceInProject(project, circuit.id, gone.id)
    for (const kept of plan.devices) {
      const device = circuit.trunkDevices?.find((item) => item.id === kept.id)
      if (!device) continue
      device.trunkPosition = kept.trunkPosition
      delete device.riserStem
    }
    syncSequentialEndpointBranchLabelsToCircuit(circuit)
    return { created: [], changed: [{ kind: 'circuit', id: circuit.id }], removed: [] }
  },
})

export const electricalDeleteEmptyRiser = defineProjectCommand({
  id: 'electrical.deleteEmptyRiser', version: 1,
  input: z.strictObject({
    circuitId,
    branchId: z.string().min(1).describe('The empty root branch that forms the riser.'),
  }),
  check(project, input) {
    const branch = findCircuit(project, input.circuitId)?.branches?.find((item) => item.id === input.branchId)
    return branch && isOneWireRootRow(branch) && (branch.stem ?? 0) > 0 && !branch.endpointIds.length
      ? { ok: true } : { ok: false, code: 'riser_not_empty', message: 'Only an empty riser can be removed' }
  },
  apply(project, input) {
    const circuit = findCircuit(project, input.circuitId)!
    const stem = circuit.branches!.find((branch) => branch.id === input.branchId)?.stem
    circuit.branches = circuit.branches!.filter((branch) => branch.id !== input.branchId)
    // The devices on the riser go with it (undo brings both back); higher risers, and their devices, renumber.
    for (const device of (circuit.trunkDevices ?? []).filter((item) => stem !== undefined && getTrunkDeviceStem(item) === stem)) deleteTrunkDeviceInProject(project, circuit.id, device.id)
    normalizeCircuitStems(circuit)
    syncSequentialEndpointBranchLabelsToCircuit(circuit)
    return { created: [], changed: [{ kind: 'circuit', id: circuit.id }], removed: [] }
  },
})
