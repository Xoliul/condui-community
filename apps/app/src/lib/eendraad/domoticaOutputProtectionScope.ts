/**
 * What a fuse or breaker on a domotica module output protects: itself and every symbol after it on
 * that output, including the symbols on legs that start after it. Cable segments are matched by the
 * symbol they start at, so the cable from the module (or from an earlier symbol) into the protection
 * is not behind it, while the cable leaving it and the legs further on are.
 */
import type { Circuit, Endpoint, ProtectionType } from '@/types/schema'
import { getDomoticaOutputFeeds } from '@/lib/eendraad/domoticaForkLegs'
import { getDomoticaOutputChain, isDomoticaOutputProtection } from '@/lib/eendraad/domoticaOutputProtection'

export interface DomoticaOutputProtectionScope {
  /** The fuse or breaker endpoint. */
  endpoint: Endpoint
  protectionType: ProtectionType
  /** Rating in amperes, undefined when the user has not set it. */
  ratingA: number | undefined
  /** The module that carries the output. */
  moduleId: string
  outputIndex: number
  /** The protection and all symbols it protects (endpoint ids). */
  downstreamIds: ReadonlySet<string>
  /** The symbols on the output after the protection that are not protections themselves, in chain order. */
  protectedEndpoints: readonly Endpoint[]
}

/** Every output protection of a circuit with the symbols behind it. */
export function getDomoticaOutputProtectionScopes(circuit: Circuit): DomoticaOutputProtectionScope[] {
  const protections = circuit.endpoints.filter((endpoint) => isDomoticaOutputProtection(endpoint) && endpoint.domoticaChildProps)
  if (protections.length === 0) return []
  const outputs = new Map<string, { moduleId: string; outputIndex: number }>()
  for (const protection of protections) {
    const ref = protection.domoticaChildProps!
    if (ref.outputGroup !== 'endpoint') continue
    outputs.set(`${ref.parentEndpointId}:${ref.outputIndex}`, { moduleId: ref.parentEndpointId, outputIndex: ref.outputIndex })
  }
  const scopes: DomoticaOutputProtectionScope[] = []
  for (const { moduleId, outputIndex } of outputs.values()) {
    const chain = getDomoticaOutputChain(circuit, moduleId, outputIndex)
    const feeds = getDomoticaOutputFeeds(chain)
    const behind = (id: string, protectionId: string): boolean => {
      const seen = new Set<string>()
      for (let at: string | undefined = id; at && !seen.has(at); at = feeds.get(at)) {
        if (at === protectionId) return true
        seen.add(at)
      }
      return false
    }
    for (const endpoint of chain) {
      if (!isDomoticaOutputProtection(endpoint)) continue
      const downstream = chain.filter((member) => behind(member.id, endpoint.id))
      const props = endpoint.protectionProps
      scopes.push({
        endpoint,
        protectionType: props?.protectionType ?? (endpoint.symbol === 'fuse' ? 'FUSE' : 'MCB'),
        ratingA: props?.ratingA,
        moduleId,
        outputIndex,
        downstreamIds: new Set(downstream.map((member) => member.id)),
        protectedEndpoints: downstream.filter((member) => member.id !== endpoint.id && !isDomoticaOutputProtection(member)),
      })
    }
  }
  return scopes
}

/** The output protections that sit in series before the cable that starts at `fromEndpointId`. */
export function getDomoticaOutputProtectionsBehindSegmentStart(
  scopes: readonly DomoticaOutputProtectionScope[],
  fromEndpointId: string | undefined
): DomoticaOutputProtectionScope[] {
  if (!fromEndpointId) return []
  return scopes.filter((scope) => scope.downstreamIds.has(fromEndpointId))
}
