import { getDomoticaLineKey } from '@/lib/eendraad/domoticaForkLegs'
import { isDomoticaPassThroughSymbol } from '@/lib/eendraad/domoticaOutputProtection'
import { addressKey, normalizeGroups } from './controlAddress'
import type { ConnectedEndpointEntry } from './controlLink'

/** Line a wired output symbol stands on; other connections are addressed on their own. */
function lineKey(entry: ConnectedEndpointEntry): string | undefined {
  const child = entry.endpoint.domoticaChildProps
  if (!child || entry.source !== 'wired' || entry.direction !== 'output' || entry.bus || entry.fedOutput) return undefined
  return `${child.outputGroup}:${child.outputIndex}:${getDomoticaLineKey(entry.endpoint)}`
}

function merge(members: ConnectedEndpointEntry[]): ConnectedEndpointEntry {
  // Members arrive in drawn order, so the last load is the one the output is named after.
  const primary = [...members].reverse().find((entry) => !isDomoticaPassThroughSymbol(entry.endpoint.symbol))
    ?? members.at(-1)!
  return {
    ...primary,
    channel: members.find((entry) => entry.channel != null)?.channel,
    groups: normalizeGroups(members.flatMap((entry) => entry.groups)),
    lineEndpointIds: members.map((entry) => entry.endpoint.id),
  }
}

/**
 * One drawn output line is one channel, however many symbols are chained on it. Symbols that hold
 * different channels stay listed apart, so conflicting addresses remain visible.
 */
export function mergeDomoticaLineConnections(connections: ConnectedEndpointEntry[]): ConnectedEndpointEntry[] {
  const lines = new Map<string, ConnectedEndpointEntry[]>()
  for (const entry of connections) {
    const key = lineKey(entry)
    if (key) lines.set(key, [...(lines.get(key) ?? []), entry])
  }
  return connections.flatMap((entry) => {
    const key = lineKey(entry)
    const members = key ? lines.get(key)! : [entry]
    if (members.length < 2) return [entry]
    const channels = new Set(members.flatMap((member) => (member.channel == null ? [] : [addressKey(member.channel)])))
    if (channels.size > 1) return [entry]
    return members[0] === entry ? [merge(members)] : []
  })
}
