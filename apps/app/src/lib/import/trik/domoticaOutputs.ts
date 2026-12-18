/**
 * How TRiK domotica module outputs land on the editor's module: output positions in TRiK's own
 * order (open Leidingen stay empty outputs), legs inside an output, and the horizontal layout.
 */
import type { Circuit, Endpoint } from '@/types/schema'
import { DOMOTICA_MAX_OUTPUTS } from '@/lib/eendraad/projectElectricalDomain'
import { circuitWantsHorizontalDomotica, drawCircuitDomoticaHorizontal } from '@/lib/eendraad/domoticaLayoutDefault'
import { getDomoticaOutputLegs, nextDomoticaLegNumber } from '@/lib/eendraad/domoticaForkLegs'
import { getHorizontalDomoticaSwitchBlock } from '@/lib/eendraad/horizontalDomoticaTerminal'
import { isHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'
import type { TrikNode } from '@/lib/import/trik/shared'
import { generateId } from '@/utils/project'

const DOMOTICA_OUTPUT_LIMIT = DOMOTICA_MAX_OUTPUTS

/** The rating of a fuse or breaker on a module output, drawn without poles and breaking capacity as TRiK does. */
export function trikOutputProtectionFields(protectionProps: Endpoint['protectionProps']): Partial<Endpoint> {
  return { protectionProps, symbolLabelDisplay: { visibility: { protectionPoles: false, protectionShortCircuit: false } } }
}

/** Where the walk stands inside one domotica module output. */
export type TrikDomoticaLine = {
  /** Set on a Leiding straight on the module: its first symbol heads that output. */
  head?: { claimed: boolean; outputIndex: number; cable?: Element }
  /** The leg the symbols are on, after a symbol of the same output. */
  leg?: { afterNodeId: string; leg: number }
  /** The symbol a Leiding hangs from; a Leiding first in its parent branches off after it. */
  ownerNodeId?: string
}

/**
 * The output names of a TRiK DomoticaModule (`NamenUitgangen`, space separated, in output order).
 * TRiK marks some names with a leading underscore (drawn as a line); that mark is dropped. Returns
 * undefined without usable names so the generated numbering stays.
 */
export function parseTrikOutputNames(module: Element): string[] | undefined {
  const raw = module.getAttribute('NamenUitgangen')
  if (!raw?.trim()) return undefined
  const names = raw.trim().split(/\s+/).map((name) => name.replace(/^_+/, ''))
  return names.some(Boolean) ? names : undefined
}

/** A domotica control CombiNode's outputs: its Children (its cells are the control itself). */
export function trikDomoticaCombiOutputs(combi: Element): Element[] {
  return Array.from(combi.querySelectorAll(':scope > Children > *')).filter((child) => child.tagName !== 'NullNode')
}

/**
 * TRiK draws a lone symbol on a cable on the cable's own line; with the circuit's cable going up,
 * a module alone on it gets its feed from below and its outputs on top: the horizontal layout.
 */
export function isTrikHorizontalDomotica(
  parent: Element,
  siblings: readonly Element[],
  walkRoot: Element | undefined,
  activeDomoticaModuleId: string | undefined,
): boolean {
  return !activeDomoticaModuleId && parent === walkRoot && parent.tagName === 'Leiding' && siblings.length === 1
}

/**
 * Puts the symbols found inside TRiK DomoticaModule trees on their module's outputs, in place: a
 * direct child heads an output, deeper symbols join their head's output (or a leg of it). A module
 * with more than 20 outputs is split over cloned modules in chunks of 20.
 */
export function assignTrikDomoticaOutputs({
  endpoints,
  endpointBranchKeys,
  sourceNodeByEndpointId,
  endpointIdByNodeId,
  remapEndpointId,
}: {
  endpoints: Endpoint[]
  endpointBranchKeys: string[]
  sourceNodeByEndpointId: ReadonlyMap<string, TrikNode>
  endpointIdByNodeId: ReadonlyMap<string, string>
  remapEndpointId: (id: string) => string
}): void {
  // Map endpoints found inside DomoticaModule trees to domotica child outputs.
  // If one module has >20 children, split over cloned modules in chunks of 20.
  const domoticaChildIdsByParentNodeId = new Map<string, string[]>()
  for (const [endpointId, sourceNode] of sourceNodeByEndpointId.entries()) {
    const parentNodeId = sourceNode.domoticaParentNodeId
    if (!parentNodeId) continue
    // Direct children include nested modules (TRiK PLC → expansion module stacks).
    if (!sourceNode.domoticaDirectChild) continue
    const remappedChildId = remapEndpointId(endpointId)
    const list = domoticaChildIdsByParentNodeId.get(parentNodeId) ?? []
    if (!list.includes(remappedChildId)) list.push(remappedChildId)
    domoticaChildIdsByParentNodeId.set(parentNodeId, list)
  }
  const endpointById = new Map(endpoints.map((ep) => [ep.id, ep]))
  const branchKeyByEndpointId = new Map(endpoints.map((ep, idx) => [ep.id, endpointBranchKeys[idx] ?? '1']))
  const endpointIndexById = new Map(endpoints.map((ep, idx) => [ep.id, idx]))
  for (const [parentNodeId, childIds] of domoticaChildIdsByParentNodeId.entries()) {
    const parentEndpointId = endpointIdByNodeId.get(parentNodeId)
    if (!parentEndpointId) continue
    const remappedParentId = remapEndpointId(parentEndpointId)
    const parentEndpoint = endpointById.get(remappedParentId)
    if (!parentEndpoint || parentEndpoint.type !== 'domotica') continue

    const chunkedChildIds: string[][] = []
    for (let idx = 0; idx < childIds.length; idx += DOMOTICA_OUTPUT_LIMIT) {
      chunkedChildIds.push(childIds.slice(idx, idx + DOMOTICA_OUTPUT_LIMIT))
    }
    const moduleEndpointIds: string[] = [parentEndpoint.id]
    const parentBranchKey = branchKeyByEndpointId.get(parentEndpoint.id) ?? '1'
    // Keep all descendants on the same branch as the domotica module (no extra A2/A3… flattening).
    for (const [endpointId, sourceNode] of sourceNodeByEndpointId.entries()) {
      if (sourceNode.domoticaParentNodeId !== parentNodeId) continue
      const remappedId = remapEndpointId(endpointId)
      const idx = endpointIndexById.get(remappedId)
      if (idx == null) continue
      endpointBranchKeys[idx] = parentBranchKey
      // Parents are visited before nested modules, which then inherit this branch.
      branchKeyByEndpointId.set(remappedId, parentBranchKey)
    }
    for (let idx = 1; idx < chunkedChildIds.length; idx += 1) {
      const clone: Endpoint = {
        ...parentEndpoint,
        id: generateId(),
        controlledEndpointIds: parentEndpoint.controlledEndpointIds ? [...parentEndpoint.controlledEndpointIds] : undefined,
        domoticaProps: parentEndpoint.domoticaProps ? { ...parentEndpoint.domoticaProps } : undefined,
      }
      endpoints.push(clone)
      endpointBranchKeys.push(branchKeyByEndpointId.get(parentEndpoint.id) ?? '1')
      endpointIndexById.set(clone.id, endpoints.length - 1)
      endpointById.set(clone.id, clone)
      moduleEndpointIds.push(clone.id)
    }
    const outputSlotByRootNodeId = new Map<string, { parentEndpointId: string; outputIndex: number }>()
    chunkedChildIds.forEach((chunk, chunkIdx) => {
      const moduleEndpoint = endpointById.get(moduleEndpointIds[chunkIdx] as string)
      if (!moduleEndpoint) return
      const chunkNodeByEndpointId = new Map<string, TrikNode>()
      for (const [epId, sourceNode] of sourceNodeByEndpointId.entries()) {
        if (!sourceNode.domoticaDirectChild) continue
        const remappedId = remapEndpointId(epId)
        if (chunk.includes(remappedId)) chunkNodeByEndpointId.set(remappedId, sourceNode)
      }
      const outputs = layoutTrikDomoticaOutputs(
        chunk,
        chunkNodeByEndpointId,
        chunkedChildIds.length === 1 ? sourceNodeByEndpointId.get(parentEndpointId)?.domoticaOutputCount : undefined,
        DOMOTICA_OUTPUT_LIMIT,
      )
      moduleEndpoint.domoticaProps = {
        ...(moduleEndpoint.domoticaProps ?? {}),
        endpointCount: outputs.count,
        endpointChildEndpointIds: outputs.slots,
      }
      chunk.forEach((childEndpointId, position) => {
        const outputIndex = outputs.outputIndexById.get(childEndpointId) ?? position
        const sourceNode = chunkNodeByEndpointId.get(childEndpointId)
        if (sourceNode?.domoticaOutputRootNodeId) {
          outputSlotByRootNodeId.set(sourceNode.domoticaOutputRootNodeId, {
            parentEndpointId: moduleEndpoint.id,
            outputIndex,
          })
        }
        const childEndpoint = endpointById.get(childEndpointId)
        if (!childEndpoint) return
        childEndpoint.domoticaChildProps = {
          parentEndpointId: moduleEndpoint.id,
          outputGroup: 'endpoint',
          outputIndex,
          ...(sourceNode?.controlChannel ? { channel: sourceNode.controlChannel } : {}),
        }
        // The name TRiK gives this output replaces the generated `{module}.{n}` row label.
        const outputName = sourceNodeByEndpointId.get(parentEndpointId)?.domoticaOutputNames?.[chunkIdx * DOMOTICA_OUTPUT_LIMIT + outputIndex]
        if (outputName) childEndpoint.domoticaRowLabel = { kind: 'literal', text: outputName }
      })
    })

    // Include deeper descendants of each direct child on the same domotica output row.
    for (const [epId, sourceNode] of sourceNodeByEndpointId.entries()) {
      if (sourceNode.domoticaParentNodeId !== parentNodeId) continue
      if (sourceNode.domoticaDirectChild) continue
      const outputRootNodeId = sourceNode.domoticaOutputRootNodeId
      if (!outputRootNodeId) continue
      const slot = outputSlotByRootNodeId.get(outputRootNodeId)
      if (!slot) continue
      const remappedId = remapEndpointId(epId)
      const childEndpoint = endpointById.get(remappedId)
      if (!childEndpoint) continue
      const fork = trikDomoticaFork(sourceNode, (nodeId) => {
        const id = endpointIdByNodeId.get(nodeId)
        return id ? remapEndpointId(id) : undefined
      })
      childEndpoint.domoticaChildProps = {
        parentEndpointId: slot.parentEndpointId,
        outputGroup: 'endpoint',
        outputIndex: slot.outputIndex,
        ...(fork ? { fork } : {}),
      }
    }
  }
  for (const endpoint of endpoints) applyEmptyTrikDomoticaOutputs(endpoint, sourceNodeByEndpointId.get(endpoint.id), DOMOTICA_OUTPUT_LIMIT)
}

type TrikDomoticaOutputLayout = {
  count: number
  /** Positional: `''` marks an output with nothing on it. */
  slots: string[]
  outputIndexById: Map<string, number>
}

/**
 * Places a module's output heads on the outputs TRiK draws them on. Without usable TRiK positions
 * (a split module, missing or clashing indices) the heads fill the outputs in order, as before.
 */
function layoutTrikDomoticaOutputs(
  headIds: readonly string[],
  nodeById: ReadonlyMap<string, TrikNode>,
  declaredCount: number | undefined,
  limit: number,
): TrikDomoticaOutputLayout {
  const indices = headIds.map((id) => nodeById.get(id)?.domoticaOutputIndex)
  const positional = declaredCount !== undefined
    && indices.every((index): index is number => index !== undefined && index >= 0 && index < limit)
    && new Set(indices).size === indices.length
  if (!positional) {
    return {
      count: Math.max(1, headIds.length),
      slots: [...headIds],
      outputIndexById: new Map(headIds.map((id, index) => [id, index])),
    }
  }
  const count = Math.max(1, Math.min(limit, declaredCount), ...indices.map((index) => (index as number) + 1))
  const slots = Array.from({ length: count }, () => '')
  headIds.forEach((id, position) => { slots[indices[position] as number] = id })
  return { count, slots, outputIndexById: new Map(headIds.map((id, position) => [id, indices[position] as number])) }
}

/** A module or control with nothing on its outputs still gets the outputs TRiK draws. */
function applyEmptyTrikDomoticaOutputs(endpoint: Endpoint, node: TrikNode | undefined, limit: number): void {
  if (!endpoint.domoticaProps || endpoint.domoticaProps.endpointCount !== undefined) return
  if (!node?.domoticaOutputCount) return
  endpoint.domoticaProps.endpointCount = Math.min(limit, node.domoticaOutputCount)
  endpoint.domoticaProps.endpointChildEndpointIds = []
}

/**
 * Symbols on different module outputs are never merged into one multiplier. On an output with a leg every
 * symbol stays apart, as TRiK draws it, so the branch stays readable; a plain chain merges as before.
 */
export function trikDomoticaLineKey(node: TrikNode, outputsWithLegs: ReadonlySet<string>): string {
  if (!node.domoticaParentNodeId) return ''
  const output = `${node.domoticaParentNodeId}|${node.domoticaOutputRootNodeId ?? ''}`
  return outputsWithLegs.has(output) ? `${output}|${node.id}` : output
}

/** The outputs (as line-key prefixes) that hold a leg. */
export function trikDomoticaOutputsWithLegs(nodes: readonly TrikNode[]): Set<string> {
  return new Set(nodes.flatMap((node) =>
    node.domoticaFork && node.domoticaParentNodeId ? [`${node.domoticaParentNodeId}|${node.domoticaOutputRootNodeId ?? ''}`] : []))
}

/** The leg a symbol is on within its output, when the symbol it starts after was imported. */
function trikDomoticaFork(
  node: TrikNode,
  endpointIdOfNode: (nodeId: string) => string | undefined,
): { afterEndpointId: string; leg: number } | undefined {
  const afterEndpointId = node.domoticaFork ? endpointIdOfNode(node.domoticaFork.afterNodeId) : undefined
  return afterEndpointId && node.domoticaFork ? { afterEndpointId, leg: node.domoticaFork.leg } : undefined
}

/**
 * Keeps the horizontal layout TRiK drew only where the editor allows it; the module stays vertical otherwise.
 * Big modules go horizontal as in TRiK, with everything on one cable beside a module on a leg of its own.
 */
export function settleTrikHorizontalDomotica(circuit: Circuit): void {
  for (const endpoint of circuit.endpoints) {
    if (endpoint.domoticaProps?.oneWireLayout !== 'horizontal') continue
    delete endpoint.domoticaProps.oneWireLayout
    if (getHorizontalDomoticaSwitchBlock(circuit, endpoint.id) === null) endpoint.domoticaProps.oneWireLayout = 'horizontal'
  }
  if (circuit.endpoints.some(isHorizontalDomotica) || !circuitWantsHorizontalDomotica(circuit)) return
  const original = new Map(circuit.endpoints.map((endpoint) => [endpoint, endpoint.domoticaChildProps]))
  tapBesideNestedModules(circuit.endpoints)
  if (!drawCircuitDomoticaHorizontal(circuit)) for (const [endpoint, place] of original) endpoint.domoticaChildProps = place
}

/** Symbols after a module on its line are taps of the same cable (a module ends its line): each gets a leg. */
function tapBesideNestedModules(endpoints: readonly Endpoint[]): void {
  const outputs = new Map<string, Endpoint[]>()
  for (const endpoint of endpoints) {
    const place = endpoint.domoticaChildProps
    if (!place) continue
    const key = `${place.parentEndpointId}|${place.outputGroup}|${place.outputIndex}`
    outputs.set(key, [...(outputs.get(key) ?? []), endpoint])
  }
  for (const children of outputs.values()) {
    const moduleId = children[0]!.domoticaChildProps!.parentEndpointId
    const feedOfModule = new Map<string, string>()
    for (const line of getDomoticaOutputLegs(children)) {
      let fork = line.afterEndpointId ? { afterEndpointId: feedOfModule.get(line.afterEndpointId) ?? line.afterEndpointId, leg: line.leg } : undefined
      if (fork && fork.afterEndpointId !== line.afterEndpointId) fork.leg = nextDomoticaLegNumber(children, fork.afterEndpointId)
      let feed = fork?.afterEndpointId ?? moduleId
      for (const [position, member] of line.members.entries()) {
        if (position > 0 && line.members[position - 1]!.symbol === 'domotica') {
          fork = { afterEndpointId: feed, leg: nextDomoticaLegNumber(children, feed) }
        }
        if (fork) member.domoticaChildProps = { ...member.domoticaChildProps!, fork }
        if (member.symbol === 'domotica') feedOfModule.set(member.id, feed)
        else feed = member.id
      }
    }
  }
}
