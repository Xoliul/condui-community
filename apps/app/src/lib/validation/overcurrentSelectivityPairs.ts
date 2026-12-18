import type { Circuit, Endpoint, TrunkDevice } from '@/types/schema'
import type { CheckContext } from './core/types'
import type { SelectivityDevice } from '@/lib/shortCircuit/overcurrentSelectivity'
import { circuitUpstreamProtections, type UpstreamProtection } from './upstreamProtection'
import { getDomoticaOutputProtectionScopes } from '@/lib/eendraad/domoticaOutputProtectionScope'
import { isIntermediateProtectionDevice, isOvercurrentProtectionType } from '@/lib/protectionKind'
import { isStructuralCarrierProtection } from '@/lib/eendraad/structuralCarrier'

export interface SelectivityMember {
  id: string
  offenderKind: 'protection' | 'device' | 'endpoint'
  label?: string
  device: SelectivityDevice
}

export interface SelectivityPair {
  upstream: SelectivityMember
  downstream: SelectivityMember
  /** The board holding the downstream device (for circuit trunk devices and output protections: the circuit's board). */
  boardId: string
}

const indexes = new WeakMap<object, SelectivityPair[]>()

function member(entry: UpstreamProtection): SelectivityMember {
  return {
    id: entry.id,
    offenderKind: entry.offenderKind,
    label: entry.label,
    device: {
      type: entry.type,
      ratingA: entry.ratingA,
      curve: entry.curve,
      tripSettings: entry.tripSettings,
      fuseClass: entry.fuseClass,
    },
  }
}

function trunkEntry(device: TrunkDevice): UpstreamProtection {
  return { ...device, type: device.protectionType!, offenderKind: 'device' }
}

/** A device that has its own overcurrent trip and is not only a carrier for others. */
function isSelectivityDevice(entry: UpstreamProtection): boolean {
  if (!isOvercurrentProtectionType(entry.type)) return false
  return !isIntermediateProtectionDevice(entry as Parameters<typeof isIntermediateProtectionDevice>[0])
}

/**
 * Domotica output protections are ordinary endpoints that the upstream index does not hold yet.
 * Adapter: their upstream is the nearest earlier output protection on the same output, otherwise
 * the nearest overcurrent device of their circuit. Replace once the index anchors them itself.
 */
function outputProtectionPairs(circuit: Circuit, chain: SelectivityMember[], boardId: string): SelectivityPair[] {
  const scopes = getDomoticaOutputProtectionScopes(circuit)
  const pairs: SelectivityPair[] = []
  for (const scope of scopes) {
    const endpoint: Endpoint = scope.endpoint
    const props = endpoint.protectionProps
    const downstream: SelectivityMember = {
      id: endpoint.id,
      offenderKind: 'endpoint',
      label: endpoint.label,
      device: { type: scope.protectionType, ratingA: scope.ratingA, curve: props?.curve },
    }
    const enclosing = scopes
      .filter((other) => other !== scope && other.downstreamIds.has(endpoint.id))
      .sort((a, b) => a.downstreamIds.size - b.downstreamIds.size)[0]
    const upstream: SelectivityMember | undefined = enclosing
      ? {
          id: enclosing.endpoint.id,
          offenderKind: 'endpoint',
          label: enclosing.endpoint.label,
          device: {
            type: enclosing.protectionType,
            ratingA: enclosing.ratingA,
            curve: enclosing.endpoint.protectionProps?.curve,
          },
        }
      : chain[0]
    if (upstream && isOvercurrentProtectionType(downstream.device.type)) pairs.push({ upstream, downstream, boardId })
  }
  return pairs
}

/**
 * Every (nearest upstream, downstream) pair of overcurrent devices, once per run. Each circuit
 * contributes its own devices: all its overcurrent trunk devices (also those after a branch, which
 * the upstream index leaves out of the circuit's own path), its board protections and its domotica
 * output protections. The nearest upstream device is the next overcurrent entry in the circuit's path.
 * Pairs where the downstream rating exceeds the upstream one are kept: the document shows them, and
 * only a rule pack with its own cascade rule skips them (see `downstreamRatedHigher`).
 */
export function overcurrentSelectivityPairs(context: CheckContext): SelectivityPair[] {
  const cached = indexes.get(context.query)
  if (cached) return cached
  const { query } = context
  const boardOfCircuit = new Map<string, string>()
  const boardOfProtection = new Map<string, string>()
  for (const panel of query.getBoards()) {
    for (const circuit of query.getCircuits(panel.id)) boardOfCircuit.set(circuit.id, panel.id)
    for (const protection of panel.protections) boardOfProtection.set(protection.id, panel.id)
  }

  const pairs = new Map<string, SelectivityPair>()
  const add = (pair: SelectivityPair) => {
    const { upstream, downstream } = pair
    const key = `${upstream.id}>${downstream.id}`
    if (!pairs.has(key)) pairs.set(key, pair)
  }

  for (const circuit of query.getCircuits()) {
    const circuitBoardId = boardOfCircuit.get(circuit.id)
    if (!circuitBoardId) continue
    const ownTrunk = [...(circuit.trunkDevices ?? [])]
      .filter((device) => device.type === 'protection' && device.protectionType != null)
      .sort((a, b) => a.trunkPosition - b.trunkPosition)
      .reverse()
      .map((device) => trunkEntry(device))
    const ownIds = new Set(ownTrunk.map(({ id }) => id))
    const path = circuitUpstreamProtections(context, circuit.id).filter((entry) => !ownIds.has(entry.id))
    // Nearest first: the circuit's trunk, then board protections, feeders and the supply.
    const chain = [...ownTrunk, ...path].filter(isSelectivityDevice)
    chain.forEach((entry, index) => {
      const upstream = chain[index + 1]
      if (!upstream || entry.supply) return
      const boardId = ownIds.has(entry.id)
        ? circuitBoardId
        : entry.offenderKind === 'protection'
          ? boardOfProtection.get(entry.id)
          : undefined
      // Trunk devices of other circuits are visited with their own circuit.
      if (!boardId || isStructuralCarrierProtection(entry as never)) return
      add({ upstream: member(upstream), downstream: member(entry), boardId })
    })
    const members = chain.map(member)
    for (const pair of outputProtectionPairs(circuit, members, circuitBoardId)) add(pair)
  }
  const result = [...pairs.values()]
  indexes.set(context.query, result)
  return result
}

/** A downstream device rated above its upstream one; the BE cascade-protection rule reports those. */
export function downstreamRatedHigher(pair: SelectivityPair): boolean {
  const up = pair.upstream.device.ratingA
  const down = pair.downstream.device.ratingA
  return up != null && down != null && down > up
}
