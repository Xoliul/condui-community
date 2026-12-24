/**
 * A fuse or miniature circuit breaker (MCB) in the chain of a domotica module output.
 *
 * Persisted as an ordinary endpoint: `symbol: 'mcb' | 'fuse'`, `type: 'fixed_appliance'`,
 * `domoticaChildProps` (the output it protects) and `protectionProps` (its own rating, the same
 * field names as a trunk protection). It belongs before the loads of that output; nothing else
 * (residual-current devices, SPDs, switches) may be placed there yet.
 */
import type { Circuit, Endpoint, ProtectionType, TrunkDevice } from '@/types/schema'
import type { EndpointProtectionProps } from '@/types/endpointProtection'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import { getDefaultTrunkDeviceProtectionProps, getVoltagePolesConfig } from '@/lib/protectionDefaults'
import { PROTECTION_SYMBOL_ID_TO_TYPE } from '@/lib/protectionKind'
import { isClampMeter } from '@/lib/eendraad/clampMeter'
import { resolveDomoticaConversionDropTarget, restoreDomoticaWireRowTarget } from '@/lib/eendraad/domoticaOutputOrdering'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'

export const DOMOTICA_OUTPUT_PROTECTION_SYMBOL_IDS = ['mcb', 'fuse'] as const

export const DOMOTICA_OUTPUT_PROTECTION_ONLY_MESSAGE =
  'Only a fuse or a miniature circuit breaker can be placed on an output.'
export const DOMOTICA_OUTPUT_PROTECTION_LOOSE_MESSAGE = 'A fuse or breaker can only be placed on a domotica output.'
export const DOMOTICA_OUTPUT_PROTECTION_MOVE_MESSAGE = 'A fuse or breaker can only be moved to a free domotica output of its circuit.'

export function isDomoticaOutputProtectionSymbolId(symbolId: string | undefined): boolean {
  return symbolId === 'mcb' || symbolId === 'fuse'
}

/** An endpoint that is a fuse or breaker on a module output (loose ones are refused on commit). */
export function isDomoticaOutputProtection(endpoint: Pick<Endpoint, 'symbol'> | undefined): boolean {
  return isDomoticaOutputProtectionSymbolId(endpoint?.symbol)
}

/** Creation defaults for a new output protection, from the same table as every other protection. */
export function getDomoticaOutputProtectionDefaults(
  symbolId: string,
  project: ProjectWithOptionalV2Electrical | null
): EndpointProtectionProps {
  const protectionType: ProtectionType = PROTECTION_SYMBOL_ID_TO_TYPE[symbolId] === 'FUSE' ? 'FUSE' : 'MCB'
  const defaults = getDefaultTrunkDeviceProtectionProps(protectionType, getVoltagePolesConfig(project))
  return {
    protectionType,
    ratingA: defaults.ratingA,
    curve: defaults.curve,
    breakingCapacityKa: defaults.breakingCapacityKa,
    breakingCapacityOption: defaults.breakingCapacityOption,
    polesConfig: defaults.polesConfig,
    poles: defaults.poles,
  }
}

/**
 * What a new output protection stores: its rating, and a compact drawing: only the rating and curve
 * are written next to it by default (outputs are close together), the rest can be switched on.
 */
export function getDomoticaOutputProtectionFields(
  symbolId: string,
  project: ProjectWithOptionalV2Electrical | null
): Pick<Endpoint, 'protectionProps' | 'symbolLabelDisplay'> {
  return {
    protectionProps: getDomoticaOutputProtectionDefaults(symbolId, project),
    symbolLabelDisplay: { visibility: { protectionPoles: false, protectionShortCircuit: false } },
  }
}

/**
 * The endpoint as a trunk-protection-shaped object, for the shared label and symbol helpers
 * (`getProtectionOneWireLabelLines` and friends take a protection or trunk device).
 */
export function getDomoticaOutputProtectionLabelSource(endpoint: Endpoint): TrunkDevice {
  const props = endpoint.protectionProps
  return {
    id: endpoint.id,
    type: 'protection',
    symbol: endpoint.symbol ?? 'mcb',
    label: endpoint.label,
    trunkPosition: 0,
    protectionType: props?.protectionType ?? (endpoint.symbol === 'fuse' ? 'FUSE' : 'MCB'),
    ratingA: props?.ratingA,
    curve: props?.curve,
    breakingCapacityKa: props?.breakingCapacityKa,
    breakingCapacityOption: props?.breakingCapacityOption,
    polesConfig: props?.polesConfig,
    poles: props?.poles,
    symbolLabelDisplay: endpoint.symbolLabelDisplay,
  }
}

/** Symbols that carry current through to what follows on the output; a load ends the chain. */
const PASS_THROUGH_SYMBOL_IDS: ReadonlySet<string> = new Set([
  'mcb',
  'fuse',
  'transformer',
  'rectifier',
  'inverter',
  'dc_dc_converter',
  'relay',
  'energy_meter',
  'junction_box',
  'terminal_strip',
  'junction_panel',
])

export function isDomoticaPassThroughSymbol(symbol: string | undefined): boolean {
  return symbol != null && PASS_THROUGH_SYMBOL_IDS.has(symbol)
}

/** The symbols in the chain of one output, in order from the module. */
export function getDomoticaOutputChain(circuit: Circuit, parentEndpointId: string, outputIndex: number): Endpoint[] {
  const members = (endpoint: Endpoint) =>
    endpoint.domoticaChildProps?.parentEndpointId === parentEndpointId &&
    endpoint.domoticaChildProps.outputGroup === 'endpoint' &&
    endpoint.domoticaChildProps.outputIndex === outputIndex
  const byId = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  for (const branch of circuit.branches ?? []) {
    if (!branch.endpointIds.includes(parentEndpointId)) continue
    return branch.endpointIds.flatMap((id) => {
      const endpoint = byId.get(id)
      return endpoint && members(endpoint) ? [endpoint] : []
    })
  }
  return circuit.endpoints.filter(members)
}

/**
 * Whether a drop of `symbolId` on `target` concerns a position on a domotica output: the module
 * itself (an output slot) or a symbol already on an output.
 */
export function isDomoticaOutputDropTarget(circuit: Circuit | undefined, target: DropTarget): boolean {
  if (!circuit || !target.endpointId) return false
  const endpoint = circuit.endpoints.find((entry) => entry.id === target.endpointId)
  if (!endpoint) return false
  return target.domoticaOutput ? endpoint.symbol === 'domotica' : !!endpoint.domoticaChildProps && !!target.domoticaChildDropIntent
}

/**
 * Where an existing fuse or breaker may be moved: an output slot with nothing else on it. Any other
 * drop would put it behind a load, push another output down or recreate it without its rating.
 */
export function isFreeDomoticaOutputTarget(circuit: Circuit | undefined, target: DropTarget, movingId: string): boolean {
  if (!circuit || !target.domoticaOutput || !isDomoticaOutputDropTarget(circuit, target)) return false
  return getDomoticaOutputChain(circuit, target.endpointId!, target.domoticaOutput.index).every((entry) => entry.id === movingId)
}

/**
 * A fuse or breaker dropped on a module output goes in front of the loads on that output: onto
 * an occupied output it becomes the new first symbol, on a symbol it goes before it, and after a
 * load it goes just before the first load. Returns the target unchanged when it names no output.
 */
export function resolveDomoticaOutputProtectionTarget(circuit: Circuit, dropTarget: DropTarget): DropTarget {
  const target = restoreDomoticaWireRowTarget(dropTarget)
  if (!isDomoticaOutputDropTarget(circuit, target)) return target
  if (target.domoticaOutput) return resolveDomoticaConversionDropTarget(circuit, target)
  const anchor = circuit.endpoints.find((entry) => entry.id === target.endpointId)!
  const ref = anchor.domoticaChildProps!
  const chain = getDomoticaOutputChain(circuit, ref.parentEndpointId, ref.outputIndex)
  const anchorIndex = chain.findIndex((entry) => entry.id === anchor.id)
  if (anchorIndex < 0) return target
  const firstLoad = chain.findIndex((entry) => !PASS_THROUGH_SYMBOL_IDS.has(entry.symbol ?? '') || isClampMeter(entry))
  const wanted = target.domoticaChildDropIntent === 'insertAfter' ? anchorIndex + 1 : anchorIndex
  const position = firstLoad >= 0 ? Math.min(wanted, firstLoad) : wanted
  const branchIds = circuit.branches?.find((branch) => branch.endpointIds.includes(anchor.id))?.endpointIds
  if (position >= chain.length) {
    const last = chain[chain.length - 1]!
    return { ...target, endpointId: last.id, domoticaChildDropIntent: 'insertAfter', insertAfterEndpointId: last.id, ...(branchIds ? { branchEndpoints: branchIds } : {}) }
  }
  const before = chain[position]!
  const index = branchIds?.indexOf(before.id) ?? -1
  return {
    ...target,
    endpointId: before.id,
    domoticaChildDropIntent: 'insertBefore',
    insertAfterEndpointId: index > 0 ? branchIds![index - 1] : null,
    ...(branchIds ? { branchEndpoints: branchIds } : {}),
  }
}
