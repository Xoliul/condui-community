/**
 * Placing a protection on an output of a horizontal domotica module: the protection becomes a real
 * `ProtectionDevice` with `feedFrom` in the panel that owns the parent circuit, heading a new child
 * circuit. The loads already on that output (its chain, legs and what hangs on nested modules) move into
 * the child circuit. See `fedChildCircuit.ts` for the storage and `layout/fedSubtreeLayout.ts` for the drawing.
 *
 * What a move changes, by design:
 * - Wire identity is circuit-scoped, so wire runs, junction anchors and plan routes of the moved symbols are
 *   rekeyed to the child circuit (`followEndpointsIntoCircuit`).
 * - `controlledEndpointIds` are circuit-local: a switch that stays in the parent no longer controls a moved
 *   point, and the other way round. Explicit control overrides across the split are dropped.
 * - The output keeps its addressing: the channel and groups of the loads on it move up to the module output
 *   (`endpointOutputWires[outputIndex]`), because the whole fed circuit is now the one addressed load. The
 *   moved loads carry none of their own. A switch or pushbutton on the output is an input of the module and
 *   keeps its address as a control link to it.
 */
import type { Branch, Circuit, Endpoint, ProtectionDevice, ProtectionType } from '@/types/schema'
import type { ProjectV2 } from '@/types/projectV2'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import { getEditableProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { findCircuitOwner, ensureRcboSensitivityOnProtection, maybeApplyAutomaticEendraadNamingForPanel } from '@/lib/eendraad/projectElectricalDomain'
import { isDrawnHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'
import { getDomoticaOutputChain, isDomoticaOutputProtection } from '@/lib/eendraad/domoticaOutputProtection'
import { getDomoticaOutputLegs } from '@/lib/eendraad/domoticaForkLegs'
import { fedChildrenOf } from '@/lib/eendraad/fedChildCircuit'
import { applyFedCircuitNamingToPanel } from '@/lib/eendraad/fedCircuitNaming'
import { followEndpointsIntoCircuit } from '@/lib/eendraad/followReplacedEndpoint'
import { HORIZONTAL_DOMOTICA_NO_SUPPLY_MESSAGE, isCircuitOnSupplySide } from '@/lib/eendraad/horizontalDomoticaTerminal'
import { isDomoticaPanelFeedEndpoint } from '@/lib/eendraad/panelSupplyLink'
import { canHaveControlLink, getConnectionDirection } from '@/lib/controlLink/controlLink'
import { normalizeChannel, normalizeGroups } from '@/lib/controlLink/controlAddress'
import { getProtectionCreationProps } from '@/lib/protectionDefaults'
import { PROTECTION_SYMBOL_ID_TO_TYPE } from '@/lib/protectionKind'
import { createDefaultAcCircuitCable, DEFAULT_AC_CIRCUIT_WIRE_LABEL_FLAGS } from '@/lib/wires/circuitWireDefaults'
import { DOMOTICA_MAX_ENDPOINT_OUTPUTS } from '@/lib/domoticaLayout'

export const FED_PROTECTION_SYMBOL_IDS = ['mcb', 'fuse', 'rcd', 'rcbo'] as const

export const FED_PROTECTION_ONLY_MESSAGE =
  'Only a fuse, a miniature circuit breaker, an RCD or an RCBO can be placed on an output of a horizontal module.'
export const FED_OUTPUT_TAKEN_MESSAGE = 'This output already has a protection with its own circuit.'
export const FED_OUTPUT_PROTECTION_ON_OUTPUT_MESSAGE =
  'Remove the fuse or breaker drawn on this output before placing a protection with its own circuit there.'
export const FED_OUTPUT_PANEL_FEED_MESSAGE = 'An output that feeds a panel cannot get a protection with its own circuit.'
export const FED_OUTPUT_MISSING_MESSAGE = 'Domotica output no longer exists.'

export function isFedProtectionSymbolId(symbolId: string | undefined): boolean {
  return symbolId === 'mcb' || symbolId === 'fuse' || symbolId === 'rcd' || symbolId === 'rcbo'
}

export interface FedOutputRef {
  circuitId: string
  moduleEndpointId: string
  outputIndex: number
  /** The drop was on the extra slot after the last output: the module gets one more output. */
  expands?: boolean
}

export type FedPlacementCheck =
  | { ok: true; ref: FedOutputRef }
  | { ok: false; code: string; message: string }

/**
 * The module output a protection drop concerns, when that module is drawn horizontal. Null for a drop
 * somewhere else and for vertical modules (which keep the endpoint-form fuse or breaker).
 */
export function resolveFedDropOutput(project: ProjectV2, target: DropTarget): FedOutputRef | null {
  if (!target.circuitId || !target.endpointId) return null
  const owner = findCircuitOwner(getEditableProjectElectricalPanels(project), target.circuitId)
  const anchor = owner?.circuit.endpoints.find((endpoint) => endpoint.id === target.endpointId)
  if (!owner || !anchor) return null
  const endpoints = owner.circuit.endpoints
  if (target.domoticaOutput) {
    if (anchor.symbol !== 'domotica' || target.domoticaOutput.group !== 'endpoint' || !isDrawnHorizontalDomotica(anchor, endpoints)) return null
    return {
      circuitId: owner.circuit.id,
      moduleEndpointId: anchor.id,
      outputIndex: target.domoticaOutput.index,
      ...(target.domoticaOutput.expands ? { expands: true } : {}),
    }
  }
  const ref = anchor.domoticaChildProps
  if (!ref || ref.outputGroup !== 'endpoint' || !target.domoticaChildDropIntent) return null
  const module = endpoints.find((endpoint) => endpoint.id === ref.parentEndpointId)
  if (!module || !isDrawnHorizontalDomotica(module, endpoints)) return null
  return { circuitId: owner.circuit.id, moduleEndpointId: module.id, outputIndex: ref.outputIndex }
}

/** Every endpoint that moves with an output: its chain and legs, what hangs on nested modules and forks after them. */
function collectMovedEndpointIds(circuit: Circuit, chain: readonly Endpoint[]): Set<string> {
  const moved = new Set(chain.map((endpoint) => endpoint.id))
  let grew = true
  while (grew) {
    grew = false
    for (const endpoint of circuit.endpoints) {
      if (moved.has(endpoint.id)) continue
      if (endpoint.domoticaChildProps && moved.has(endpoint.domoticaChildProps.parentEndpointId)) {
        moved.add(endpoint.id)
        grew = true
      }
    }
    for (const branch of circuit.branches ?? []) {
      if (!branch.forkFrom || !moved.has(branch.forkFrom.afterEndpointId)) continue
      for (const id of branch.endpointIds) {
        if (!moved.has(id)) {
          moved.add(id)
          grew = true
        }
      }
    }
  }
  return moved
}

export function checkFedProtectionPlacement(project: ProjectV2, ref: FedOutputRef, symbolId: string): FedPlacementCheck {
  if (!isFedProtectionSymbolId(symbolId))
    return { ok: false, code: 'output_protection_only', message: FED_PROTECTION_ONLY_MESSAGE }
  const owner = findCircuitOwner(getEditableProjectElectricalPanels(project), ref.circuitId)
  if (!owner) return { ok: false, code: 'circuit_not_found', message: 'Circuit not found' }
  if (isCircuitOnSupplySide(owner.circuit, owner))
    return { ok: false, code: 'horizontal_domotica_no_supply', message: HORIZONTAL_DOMOTICA_NO_SUPPLY_MESSAGE }
  const module = owner.circuit.endpoints.find((endpoint) => endpoint.id === ref.moduleEndpointId)
  if (!module || module.symbol !== 'domotica') return { ok: false, code: 'output_not_found', message: FED_OUTPUT_MISSING_MESSAGE }
  if (!isDrawnHorizontalDomotica(module, owner.circuit.endpoints))
    return { ok: false, code: 'module_not_horizontal', message: FED_OUTPUT_MISSING_MESSAGE }
  const count = module.domoticaProps?.endpointCount ?? 1
  const index = ref.outputIndex
  if (!Number.isInteger(index) || index < 0 || index >= DOMOTICA_MAX_ENDPOINT_OUTPUTS || index > count || (index === count && !ref.expands))
    return { ok: false, code: 'output_not_found', message: FED_OUTPUT_MISSING_MESSAGE }
  if (fedChildrenOf(project, ref.circuitId, ref.moduleEndpointId, index).length > 0)
    return { ok: false, code: 'output_has_fed_head', message: FED_OUTPUT_TAKEN_MESSAGE }
  const chain = getDomoticaOutputChain(owner.circuit, module.id, index)
  if (chain.some(isDomoticaOutputProtection))
    return { ok: false, code: 'output_protection_on_output', message: FED_OUTPUT_PROTECTION_ON_OUTPUT_MESSAGE }
  const moved = collectMovedEndpointIds(owner.circuit, chain)
  if (owner.circuit.endpoints.some((endpoint) => moved.has(endpoint.id) && isDomoticaPanelFeedEndpoint(endpoint)))
    return { ok: false, code: 'output_feed', message: FED_OUTPUT_PANEL_FEED_MESSAGE }
  return { ok: true, ref }
}

export interface FedPlacementResult {
  protectionId: string
  circuitId: string
  panelId: string
  movedEndpointIds: string[]
}

/**
 * Moves the channel and groups of the output's loads onto the module output. The channel of the main run wins
 * over a leg's (as on the drawing); groups of every load are joined. A bus output addresses its devices, not
 * the output, so nothing is lifted there. Inputs (switches) keep their own addresses.
 */
function liftOutputAddressing(module: Endpoint, outputIndex: number, chain: readonly Endpoint[]): void {
  const props = module.domoticaProps
  if (!props || props.endpointOutputWires?.[outputIndex]?.connectionType === 'bus') return
  const loads = chain
    .filter((endpoint) => endpoint.domoticaChildProps && getConnectionDirection(endpoint) === 'output')
    .sort((a, b) => (a.domoticaChildProps?.fork ? 1 : 0) - (b.domoticaChildProps?.fork ? 1 : 0))
  const channel = loads.map((endpoint) => normalizeChannel(endpoint.domoticaChildProps?.channel)).find((value) => value != null)
  const groups = normalizeGroups(loads.flatMap((endpoint) => endpoint.domoticaChildProps?.groups ?? []))
  if (channel == null && groups.length === 0) return
  const wires = [...(props.endpointOutputWires ?? [])]
  while (wires.length <= outputIndex) wires.push({})
  const wire = { ...wires[outputIndex] }
  if (channel != null) wire.channel = channel
  if (groups.length > 0) wire.groups = normalizeGroups([...(wire.groups ?? []), ...groups])
  wires[outputIndex] = wire
  props.endpointOutputWires = wires
}

/**
 * Creates the fed head and its circuit on a project draft and moves the loads of the output into it.
 * The caller has run {@link checkFedProtectionPlacement}; returns null when the check fails again.
 */
export function placeFedProtectionInProject(
  project: ProjectV2,
  ref: FedOutputRef,
  symbolId: string,
  newId: () => string
): FedPlacementResult | null {
  if (!checkFedProtectionPlacement(project, ref, symbolId).ok) return null
  const owner = findCircuitOwner(getEditableProjectElectricalPanels(project), ref.circuitId)!
  const { circuit, panel } = owner
  const module = circuit.endpoints.find((endpoint) => endpoint.id === ref.moduleEndpointId)!
  const protectionType: ProtectionType = PROTECTION_SYMBOL_ID_TO_TYPE[symbolId] ?? 'MCB'

  if (ref.expands && module.domoticaProps) {
    module.domoticaProps.endpointCount = (module.domoticaProps.endpointCount ?? 1) + 1
  }
  const chain = getDomoticaOutputChain(circuit, module.id, ref.outputIndex)
  const moved = collectMovedEndpointIds(circuit, chain)
  const endpointsBefore = circuit.endpoints
  const wasHorizontal = new Map(
    endpointsBefore.filter((endpoint) => moved.has(endpoint.id) && endpoint.symbol === 'domotica')
      .map((endpoint) => [endpoint.id, isDrawnHorizontalDomotica(endpoint, endpointsBefore)] as const)
  )

  // Which line of the output (main run or a leg) every moved symbol is on; what hangs on a nested module follows it.
  const legs = getDomoticaOutputLegs(chain)
  const lineByEndpoint = new Map<string, number>()
  legs.forEach((leg, index) => leg.members.forEach((member) => lineByEndpoint.set(member.id, index)))
  const lineOf = (endpoint: Endpoint): number => {
    const seen = new Set<string>()
    let current: Endpoint | undefined = endpoint
    while (current && !seen.has(current.id)) {
      seen.add(current.id)
      const line = lineByEndpoint.get(current.id)
      if (line !== undefined) return line
      const parentId: string | undefined = current.domoticaChildProps?.parentEndpointId
      current = parentId ? circuit.endpoints.find((candidate) => candidate.id === parentId) : undefined
    }
    return 0
  }

  const chainIds = new Set(chain.map((endpoint) => endpoint.id))
  const sourceBranches: Branch[] = circuit.branches?.length
    ? circuit.branches
    : [{ id: '', label: '', endpointIds: circuit.endpoints.map((endpoint) => endpoint.id) }]
  const childBranches: Branch[] = []
  for (const branch of sourceBranches) {
    const ids = branch.endpointIds.filter((id) => moved.has(id))
    if (!ids.length) continue
    const byLine = new Map<number, string[]>()
    for (const id of ids) {
      const line = lineOf(circuit.endpoints.find((endpoint) => endpoint.id === id)!)
      byLine.set(line, [...(byLine.get(line) ?? []), id])
    }
    const keepsFork = !!branch.forkFrom && moved.has(branch.forkFrom.afterEndpointId)
    for (const [line, endpointIds] of [...byLine].sort(([a], [b]) => a - b)) {
      const after = line > 0 ? legs[line]?.afterEndpointId : undefined
      childBranches.push({
        id: newId(),
        label: '',
        endpointIds,
        ...(keepsFork && line === 0 ? { forkFrom: branch.forkFrom } : {}),
        ...(after && moved.has(after) ? { forkFrom: { afterEndpointId: after } } : {}),
      })
    }
  }

  liftOutputAddressing(module, ref.outputIndex, chain)

  // Move the endpoints (kept in the circuit's order) and detach the chain from the module's output.
  const movedEndpoints = circuit.endpoints.filter((endpoint) => moved.has(endpoint.id))
  for (const endpoint of movedEndpoints) {
    if (!chainIds.has(endpoint.id)) continue
    const place = endpoint.domoticaChildProps
    delete endpoint.domoticaChildProps
    if (place && getConnectionDirection(endpoint) === 'input' && canHaveControlLink(endpoint) && !endpoint.controlLink && (place.channel || place.groups?.length || place.buttonAddresses?.length)) {
      endpoint.controlLink = {
        deviceId: module.id,
        ...(place.channel ? { channel: place.channel } : {}),
        ...(place.groups?.length ? { groups: [...place.groups] } : {}),
        ...(place.buttonAddresses?.length ? { buttonAddresses: place.buttonAddresses.map((entry) => ({ ...entry })) } : {}),
      }
    }
    // A nested module is drawn horizontal because its parent is; keep that now that it has no parent.
    if (endpoint.symbol === 'domotica' && wasHorizontal.get(endpoint.id) && endpoint.domoticaProps)
      endpoint.domoticaProps.oneWireLayout = 'horizontal'
  }
  const remaining = circuit.endpoints.filter((endpoint) => !moved.has(endpoint.id))
  // Control overrides are circuit-local; a split drops the ones that now cross it.
  const movedSet = new Set(moved)
  for (const endpoint of remaining) {
    if (endpoint.controlledEndpointIds?.some((id) => movedSet.has(id)))
      endpoint.controlledEndpointIds = endpoint.controlledEndpointIds.filter((id) => !movedSet.has(id))
  }
  for (const endpoint of movedEndpoints) {
    if (endpoint.controlledEndpointIds?.some((id) => !movedSet.has(id)))
      endpoint.controlledEndpointIds = endpoint.controlledEndpointIds.filter((id) => movedSet.has(id))
  }
  circuit.endpoints = remaining
  if (circuit.branches?.length) {
    circuit.branches = circuit.branches
      .map((branch) => ({ ...branch, endpointIds: branch.endpointIds.filter((id) => !moved.has(id)) }))
      .filter((branch) => branch.endpointIds.length > 0 || branch.keepEmpty)
  }
  if (module.domoticaProps?.endpointChildEndpointIds) {
    module.domoticaProps.endpointChildEndpointIds = module.domoticaProps.endpointChildEndpointIds.map(
      (id, index) => (index === ref.outputIndex || chainIds.has(id) ? '' : id)
    )
  }

  const childId = newId()
  const outputCable = module.domoticaProps?.endpointOutputWires?.[ref.outputIndex]?.cable
  const child: Circuit = {
    id: childId,
    code: '',
    kind: 'other',
    cable: outputCable ? { ...outputCable } : createDefaultAcCircuitCable(),
    endpoints: movedEndpoints,
    ...(childBranches.length ? { branches: childBranches } : {}),
    ...DEFAULT_AC_CIRCUIT_WIRE_LABEL_FLAGS,
  }
  const head: ProtectionDevice = {
    id: newId(),
    type: protectionType,
    label: '',
    circuits: [child],
    feedFrom: { circuitId: circuit.id, moduleEndpointId: module.id, outputIndex: ref.outputIndex },
    ...getProtectionCreationProps(project, protectionType),
  }
  ensureRcboSensitivityOnProtection(head)
  panel.protections.push(head)

  followEndpointsIntoCircuit(project, [...moved], circuit.id, child.id)
  applyFedCircuitNamingToPanel(panel)
  maybeApplyAutomaticEendraadNamingForPanel(project, panel.id)
  return { protectionId: head.id, circuitId: child.id, panelId: panel.id, movedEndpointIds: [...moved] }
}
