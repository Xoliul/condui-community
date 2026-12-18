import { isDomoticaPassThroughSymbol } from '@/lib/eendraad/domoticaOutputProtection'
import type { ControlSystem, Endpoint } from '@/types/schema'
import type { AddressTableDevice, AddressTableRow } from './addressTable'
import { setControlButtonAddress } from './buttonAddressing'
import { addressKey, normalizeGroups, validateGroup } from './controlAddress'
import type { ControlGroupNames } from './controlGroupNames'
import { getRowGroupSystem } from './controlGroupTree'

type ControlLink = NonNullable<Endpoint['controlLink']>
type DomoticaChildProps = NonNullable<Endpoint['domoticaChildProps']>

export interface AddressingPatch { channel?: string; groups?: string[] }
export interface AddressingChange { row: AddressTableRow; patch: AddressingPatch }

export type AddressingEdit =
  | { kind: 'endpoint'; ids: string[]; set: { domoticaChildProps?: DomoticaChildProps; controlLink?: ControlLink } }
  | { kind: 'domoticaOutputWire'; ids: string[]; outputGroup: 'endpoint'; outputIndex: number; set: AddressingPatch }

/**
 * The property edits that write channels and groups of address list rows to where each connection
 * stores them. Several rows of one symbol (its buttons) or of one output line compose into one edit.
 */
export function addressingEdits(
  changes: readonly AddressingChange[],
  endpointOf: (id: string) => Endpoint | undefined,
): AddressingEdit[] {
  const fed: AddressingEdit[] = []
  const drafts = new Map<string, { domoticaChildProps?: DomoticaChildProps; controlLink?: ControlLink }>()
  const draft = (id: string) => {
    const existing = drafts.get(id)
    if (existing) return existing
    const created = {}
    drafts.set(id, created)
    return created as { domoticaChildProps?: DomoticaChildProps; controlLink?: ControlLink }
  }
  const writeChild = (endpoint: Endpoint, next: (current: DomoticaChildProps) => DomoticaChildProps) => {
    const current = drafts.get(endpoint.id)?.domoticaChildProps ?? endpoint.domoticaChildProps
    if (current) draft(endpoint.id).domoticaChildProps = next(current)
  }
  for (const { row, patch } of changes) {
    // A module output with a circuit of its own keeps its address on the module output.
    if (row.fedOutput) {
      fed.push({ kind: 'domoticaOutputWire', ids: [row.endpointId], outputGroup: 'endpoint', outputIndex: row.fedOutput.outputIndex, set: patch })
      continue
    }
    const endpoint = endpointOf(row.endpointId)
    if (!endpoint) continue
    if (row.lineEndpointIds && row.buttonIndex == null) {
      // Every load on the line gets the value; symbols it only passes through drop theirs.
      const line = row.lineEndpointIds.flatMap((id) => endpointOf(id) ?? [])
      const loads = line.filter((member) => !isDomoticaPassThroughSymbol(member.symbol))
      const targets = loads.length > 0 ? loads : line.slice(-1)
      for (const member of line) {
        const child = member.domoticaChildProps
        if (!child) continue
        if (targets.includes(member)) writeChild(member, (current) => ({ ...current, ...patch }))
        else if (child.channel != null || child.groups?.length) {
          writeChild(member, (current) => ({
            ...current,
            ...('channel' in patch ? { channel: undefined } : {}),
            ...('groups' in patch ? { groups: [] } : {}),
          }))
        }
      }
      continue
    }
    const link = drafts.get(row.endpointId)?.controlLink ?? endpoint.controlLink
    if (row.source === 'linked' && link) {
      draft(row.endpointId).controlLink = row.buttonIndex == null
        ? { ...link, ...patch }
        : setControlButtonAddress(link, row.buttonIndex, patch)
    } else {
      writeChild(endpoint, (current) => row.buttonIndex == null
        ? { ...current, ...patch }
        : setControlButtonAddress(current, row.buttonIndex, patch))
    }
  }
  return [...[...drafts].map(([id, set]): AddressingEdit => ({ kind: 'endpoint', ids: [id], set })), ...fed]
}

/** `address` with the leading segments of `from` replaced; other text is returned as is. */
export function renumberAddress(address: string, from: string, to: string): string {
  const key = addressKey(address)
  const source = addressKey(from)
  if (key === source) return to
  // Only numeric KNX addresses have levels below them: `1` never matches `10/0/1` or the text `1/`.
  const numeric = /^\d+(\/\d+){1,2}$/.test(key) && /^\d+(\/\d+)?$/.test(source)
  return numeric && key.startsWith(`${source}/`) ? `${to}${address.trim().slice(from.trim().length)}` : address
}

/** Both descriptions of two groups that become one, the group that was there first. */
export const mergedGroupName = (existing: string, incoming: string): string =>
  !existing || existing === incoming ? incoming : !incoming ? existing : `${existing} + ${incoming}`.slice(0, 200)

export interface GroupRenumberPlan {
  changes: AddressingChange[]
  /** Names of the whole system after the move, keyed by address. */
  names: Record<string, string>
  /** Groups that would combine two different descriptions. */
  conflicts: Array<{ address: string; name: string }>
  /** The destination already has connections or a name. */
  merges: boolean
}

/** What giving the group `from` (with everything below it) the address `to` changes. */
export function planGroupRenumber(
  devices: readonly AddressTableDevice[],
  allNames: ControlGroupNames | undefined,
  system: ControlSystem,
  from: string,
  to: string,
): GroupRenumberPlan {
  const move = (address: string) => renumberAddress(address, from, to)
  const moves = (address: string) => move(address) !== address
  const changes: AddressingChange[] = []
  const staying = new Set<string>()
  for (const device of devices) {
    for (const row of device.rows) {
      if (getRowGroupSystem(row, device) !== system) continue
      for (const group of row.groups) if (!moves(group)) staying.add(addressKey(group))
      if (row.groups.some(moves)) changes.push({ row, patch: { groups: normalizeGroups(row.groups.map(move)) } })
    }
  }
  const names: Record<string, string> = {}
  const spelling = new Map<string, string>()
  const conflicts: GroupRenumberPlan['conflicts'] = []
  let merges = changes.some((change) => change.row.groups.some((group) => moves(group) && staying.has(addressKey(move(group)))))
  const entries = Object.entries(allNames?.[system] ?? {})
  for (const [address, name] of entries.filter(([address]) => !moves(address))) {
    names[address] = name
    spelling.set(addressKey(address), address)
  }
  for (const [address, name] of entries.filter(([address]) => moves(address))) {
    const target = move(address)
    const known = spelling.get(addressKey(target))
    if (known == null) {
      names[target] = name
      spelling.set(addressKey(target), target)
      continue
    }
    merges = true
    const existing = names[known]!
    names[known] = mergedGroupName(existing, name)
    if (existing && name && existing !== name) conflicts.push({ address: known, name: names[known]! })
  }
  return { changes, names, conflicts, merges }
}

/** The address a group gets when the user types `segment` for its last level, or why not. */
export function resolveGroupSegment(
  system: ControlSystem,
  from: string,
  segment: string,
  hasChildren: boolean,
): string | undefined {
  const value = segment.trim()
  const numeric = system === 'knx' && /^\d+(\/\d+){0,2}$/.test(from)
  if (!numeric) {
    if (!value || value.length > 40 || /[,;]/.test(value)) return undefined
    return system === 'dali' && !validateGroup(system, value) ? undefined : value
  }
  if (!/^\d+$/.test(value)) return undefined
  const parts = from.split('/')
  const depth = parts.length - 1
  const max = depth === 0 ? 31 : depth === 2 ? 255 : hasChildren ? 7 : 2047
  if (Number(value) > max) return undefined
  return [...parts.slice(0, -1), String(Number(value))].join('/')
}

/** Highest number in use plus one, so the new group lands at the bottom; past the limit, the lowest free one. */
function nextNumber(used: number[], first: number, max: number): number | undefined {
  const next = used.length ? Math.max(...used) + 1 : first
  if (next <= max) return next
  for (let value = 0; value <= max; value++) if (!used.includes(value)) return value
  return undefined
}

/**
 * The address of a new group under `parent` (or at the top of the system).
 * `addresses` are all addresses of the system, used or only named.
 */
export function nextGroupAddress(addresses: readonly string[], system: ControlSystem, parent?: string): string | undefined {
  if (system === 'knx') {
    const numeric = addresses.filter((address) => /^\d+(\/\d+){0,2}$/.test(address)).map((address) => address.split('/'))
    const prefix = parent ? parent.split('/') : []
    const depth = prefix.length
    if (depth > 2) return undefined
    const used = numeric
      .filter((parts) => parts.length > depth && prefix.every((part, index) => parts[index] === part))
      .map((parts) => Number(parts[depth]))
    // Two-level projects (`main/group`) keep that form; anything else is main/middle/group.
    const twoLevel = !numeric.some((parts) => parts.length === 3) && numeric.some((parts) => parts.length === 2)
    const value = nextNumber(used, depth === 1 && !twoLevel ? 0 : 1, depth === 0 ? 31 : depth === 2 ? 255 : twoLevel ? 2047 : 7)
    return value == null ? undefined : [...prefix, value].join('/')
  }
  const pattern = system === 'dali' ? /^g(\d+)$/i : /^(\d+)$/
  const used = addresses.flatMap((address) => pattern.exec(address)?.[1] ?? []).map(Number)
  const value = nextNumber(used, system === 'dali' ? 0 : 1, system === 'dali' ? 15 : 9999)
  return value == null ? undefined : system === 'dali' ? `G${value}` : String(value)
}

/** Whether connections can be put straight into this group; KNX main and middle groups only hold others. */
export function groupTakesMembers(
  system: ControlSystem,
  node: { address: string; members: readonly unknown[]; children: readonly unknown[] },
  addresses: readonly string[],
): boolean {
  if (node.children.length > 0) return false
  if (system !== 'knx' || !/^\d+(\/\d+){0,2}$/.test(node.address)) return true
  const depth = node.address.split('/').length
  if (depth === 3 || node.members.length > 0) return true
  return depth === 2 && !addresses.some((address) => address.split('/').length === 3) &&
    addresses.some((address) => address.split('/').length === 2 && address !== node.address)
}
