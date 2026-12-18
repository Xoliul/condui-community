import type { ControlSystem } from '@/types/schema'
import type { AddressTableDevice, AddressTableRow } from './addressTable'
import { addressKey } from './controlAddress'
import { groupNameSystem, type ControlGroupNames } from './controlGroupNames'

export type ControlGroupMember = AddressTableRow & { deviceLabel: string }

export interface ControlGroupNode {
  /** Full address up to this level (`1`, `1/1`, `1/1/3`), or the stored text of a function. */
  address: string
  name: string
  /** Connections that hold exactly this address. */
  members: ControlGroupMember[]
  children: ControlGroupNode[]
}

export interface ControlGroupSystem {
  system: ControlSystem
  nodes: ControlGroupNode[]
}

/** System a connection's groups belong to: its own bus, else its module's. */
export const getRowGroupSystem = (row: AddressTableRow, device: Pick<AddressTableDevice, 'system'>): ControlSystem =>
  groupNameSystem(row.system ?? device.system)

const HIERARCHICAL = /^\d+(\/\d+){1,2}$/

const compare = (left: ControlGroupNode, right: ControlGroupNode) =>
  left.address.localeCompare(right.address, undefined, { numeric: true, sensitivity: 'base' })

/**
 * Groups per system. KNX addresses written as `main/group` or `main/middle/group` form a tree; anything
 * else, on any system, stays a flat entry with its text untouched. Named addresses show even when unused.
 */
export function buildControlGroupTree(
  devices: readonly AddressTableDevice[],
  names: ControlGroupNames | undefined,
): ControlGroupSystem[] {
  const systems = new Map<ControlSystem, Map<string, ControlGroupNode>>()
  const roots = new Map<ControlSystem, ControlGroupNode[]>()

  const node = (system: ControlSystem, address: string): ControlGroupNode => {
    const index = systems.get(system) ?? new Map<string, ControlGroupNode>()
    systems.set(system, index)
    const key = addressKey(address)
    const existing = index.get(key)
    if (existing) return existing
    const created: ControlGroupNode = { address, name: names?.[system]?.[address] ?? '', members: [], children: [] }
    index.set(key, created)
    const tree = system === 'knx' && (HIERARCHICAL.test(address) || /^\d+$/.test(address))
    const slash = address.lastIndexOf('/')
    if (tree && slash > 0) node(system, address.slice(0, slash)).children.push(created)
    else roots.set(system, [...(roots.get(system) ?? []), created])
    return created
  }

  for (const [system, entries] of Object.entries(names ?? {}) as Array<[ControlSystem, Record<string, string>]>) {
    for (const address of Object.keys(entries)) node(system, address)
  }
  for (const device of devices) {
    for (const row of device.rows) {
      for (const group of row.groups) {
        node(getRowGroupSystem(row, device), group).members.push({ ...row, deviceLabel: device.label })
      }
    }
  }
  const sort = (nodes: ControlGroupNode[]): ControlGroupNode[] =>
    nodes.sort(compare).map((entry) => ({ ...entry, children: sort(entry.children) }))
  return [...roots].map(([system, nodes]) => ({ system, nodes: sort(nodes) })).sort((a, b) => a.system.localeCompare(b.system))
}

/** Keeps the nodes whose address, name or members match, with everything below a match. */
export function filterControlGroupTree(
  nodes: ControlGroupNode[],
  matches: (text: Array<string | undefined>) => boolean,
): ControlGroupNode[] {
  return nodes.flatMap((node) => {
    if (matches([node.address, node.name])) return [node]
    const children = filterControlGroupTree(node.children, matches)
    const members = node.members.filter((row) => matches([row.load, row.outputName, row.deviceLabel, row.channel, row.circuit]))
    return children.length > 0 || members.length > 0 ? [{ ...node, children, members }] : []
  })
}
