/**
 * A split board fed straight from an inverter draws its backup rail behind the protections on the
 * inverter's backup line. This keeps the supply assembly saying the same: the rail's direct handoff
 * is fed from the end of that series chain, or from the inverter's backup port without one.
 */
import { getConverterBackupChain } from '@/lib/eendraad/converterBackupChain'
import {
  editProjectSupplyAssemblies,
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
  selectProjectSupplyAssemblies,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { getSupplyFeedDevicesForPanel } from '@/lib/feedTopology'
import { findPanelById } from '@/lib/panel/panelTree'
import type { OffGridSupplyAssembly, SupplyConnection } from '@/types/supplyAssembly'
import { findDirectConverterBackupProtection } from './directConverterBackupUpgrade'
import { attachDirectConverterBackupCircuit } from './editorIntegration'

const RAIL_NODE_PREFIX = 'direct-inverter-panel-handoff-'
const railNodeId = (panelId: string): string => `${RAIL_NODE_PREFIX}${panelId}`

type BackupChain = NonNullable<ReturnType<typeof findDirectConverterBackupProtection>>

/** Assembly node ids of the chain, from the inverter outwards. */
function chainNodeIds({ protection, circuit }: BackupChain): string[] {
  return [
    `converter-backup-protection-${protection.id}`,
    ...getConverterBackupChain(circuit).map((device) => device.id),
  ]
}

function incoming(assembly: OffGridSupplyAssembly, nodeId: string): SupplyConnection | undefined {
  return assembly.connections.find((connection) => connection.endpoints[1].nodeId === nodeId)
}

/**
 * Points the rail's handoff at the end of `chain`. Replaces objects instead of editing them, so it
 * also works on an assembly that shares frozen parts with the stored one. Wire settings come from
 * `previous` when rebuilding the chain dropped the connection. Returns whether anything changed.
 */
export function routeDirectBackupRail(
  assembly: OffGridSupplyAssembly,
  panelId: string,
  chain: BackupChain | null,
  previous: OffGridSupplyAssembly = assembly
): boolean {
  const target = assembly.nodes.find((node) => node.id === railNodeId(panelId))
  if (!target) return false
  const tailId = chain ? chainNodeIds(chain).at(-1) : undefined
  const tail = assembly.nodes.find((node) => node.id === tailId)
  const inverter = assembly.nodes.find(
    (node) => node.kind === 'inverter-unit' && node.symbol === 'inverter'
  )
  const source = tail ?? inverter
  const portId = tail
    ? 'load'
    : inverter?.ports.find((port) => port.role === 'inverter-backup-ac')?.id
  if (!source || !portId) return false
  const current = incoming(assembly, target.id)
  const pathRole = tail ? 'load-ac' : 'inverter-backup-ac'
  if (
    current?.endpoints[0].nodeId === source.id &&
    current.endpoints[0].portId === portId &&
    current.pathRole === pathRole
  ) {
    return false
  }
  const kept = current ?? incoming(previous, target.id)
  const conductors = target.ports[0]?.conductors ?? []
  const next: SupplyConnection = {
    ...(kept ?? {
      id: `${inverter?.id ?? source.id}-to-${target.id}`,
      domain: 'AC',
      conductors: [...conductors],
    }),
    endpoints: [
      { nodeId: source.id, portId },
      { nodeId: target.id, portId: 'in' },
    ],
    pathRole,
  }
  assembly.connections = [
    ...assembly.connections.filter((connection) => connection !== current),
    next,
  ]
  // The end of the chain feeds both the rail and the chain's own circuit.
  assembly.nodes = assembly.nodes.map((node) =>
    node.id === source.id
      ? {
          ...node,
          ports: node.ports.map((port) =>
            port.id === portId ? { ...port, maxConnections: 'many' as const } : port
          ),
        }
      : node
  )
  return true
}

/** Node ids wired between the inverter and `endId`, including `endId` itself. */
function wiredBack(assembly: OffGridSupplyAssembly, endId: string, inverterId: string): string[] {
  const ids: string[] = []
  let nodeId: string | undefined = endId
  while (nodeId && nodeId !== inverterId && !ids.includes(nodeId)) {
    ids.push(nodeId)
    nodeId = incoming(assembly, nodeId)?.endpoints[0].nodeId
  }
  return ids
}

function removeNodes(assembly: OffGridSupplyAssembly, ids: ReadonlySet<string>): void {
  assembly.nodes = assembly.nodes.filter((node) => !ids.has(node.id))
  assembly.connections = assembly.connections.filter((connection) =>
    connection.endpoints.every((endpoint) => !ids.has(endpoint.nodeId))
  )
  assembly.loadHandoffs = assembly.loadHandoffs.filter((handoff) => !ids.has(handoff.handoffNodeId))
}

/** Removes the wiring of backup chains whose circuit no longer exists. */
function removeOrphanedChains(
  assembly: OffGridSupplyAssembly,
  circuitIds: ReadonlySet<string>,
  inverterId: string
): boolean {
  const orphaned = new Set(
    assembly.loadHandoffs
      .filter(({ target }) => target.kind === 'circuit-input' && !circuitIds.has(target.circuitId))
      .filter((handoff) => handoff.id.startsWith('converter-backup-load-'))
      .flatMap((handoff) => wiredBack(assembly, handoff.handoffNodeId, inverterId))
  )
  if (orphaned.size === 0) return false
  removeNodes(assembly, orphaned)
  return true
}

/** A freshly rebuilt backup chain with the rail fed from its end. */
export function withDirectBackupRail(
  rebuilt: OffGridSupplyAssembly,
  panelId: string,
  chain: BackupChain,
  previous: OffGridSupplyAssembly
): OffGridSupplyAssembly {
  routeDirectBackupRail(rebuilt, panelId, chain, previous)
  return rebuilt
}

/** Whether the assembly wires the chain in the circuit's current order. */
function wiresChain(assembly: OffGridSupplyAssembly, chain: BackupChain): boolean {
  const ids = [...chainNodeIds(chain), `converter-backup-handoff-${chain.circuit.id}`]
  return ids.every((id, index) => {
    const from = incoming(assembly, id)?.endpoints[0].nodeId
    return index === 0 ? from === chain.circuit.supplySource?.converterId : from === ids[index - 1]
  })
}

/** Wires the chain again, keeping its wire settings and the board it feeds. */
function rewireChain(
  assembly: OffGridSupplyAssembly,
  converter: Parameters<typeof attachDirectConverterBackupCircuit>[1],
  chain: BackupChain,
  panelId: string
): void {
  const handoffNodeId = `converter-backup-handoff-${chain.circuit.id}`
  // Devices the chain no longer holds leave the assembly with their connections.
  const current = new Set(chainNodeIds(chain))
  const dropped = wiredBack(assembly, handoffNodeId, converter.id).filter(
    (id) => id !== handoffNodeId && !current.has(id)
  )
  // Compared without the owner's prefix: another breaker may own the circuit by now.
  const wireKey = (id: string) => id.replaceAll('converter-backup-protection-', '')
  const wires = new Map(
    assembly.connections.map((item) => [wireKey(item.id), item.wireProperties])
  )
  const target = assembly.loadHandoffs.find((item) => item.handoffNodeId === handoffNodeId)?.target
  removeNodes(assembly, new Set(dropped))
  Object.assign(
    assembly,
    attachDirectConverterBackupCircuit(
      assembly,
      converter,
      chain.protection,
      chain.circuit,
      panelId
    )
  )
  assembly.connections = assembly.connections.map((item) => {
    const wireProperties = wires.get(wireKey(item.id))
    return wireProperties && !item.wireProperties ? { ...item, wireProperties } : item
  })
  if (target) {
    assembly.loadHandoffs = assembly.loadHandoffs.map((item) =>
      item.handoffNodeId === handoffNodeId ? { ...item, target } : item
    )
  }
}

/** The same for every main board that has such a rail; other boards stay untouched. */
export function reconcileDirectBackupRailFeeds(project: ProjectWithOptionalV2Electrical): void {
  for (const panel of getProjectElectricalPanels(project)) {
    reconcileDirectBackupRailFeed(project, panel.id)
  }
}

export function hasDirectBackupRail(project: ProjectWithOptionalV2Electrical): boolean {
  return selectProjectSupplyAssemblies(project).some((assembly) =>
    assembly.nodes.some((node) => node.id.startsWith(RAIL_NODE_PREFIX))
  )
}

/**
 * Brings a stored project in line after an edit or a load: a chain whose devices changed is wired
 * again, then the backup rail is fed from its end.
 */
export function reconcileDirectBackupRailFeed(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): boolean {
  const installation = getProjectElectricalInstallation(project)
  if (!installation) return false
  const converter = getSupplyFeedDevicesForPanel(
    installation,
    getProjectElectricalPanels(project),
    panelId,
    'root'
  ).find((device) => device.supplyPath === 'converter-branch')
  if (!converter) return false
  const index = selectProjectSupplyAssemblies(project).findIndex((assembly) =>
    assembly.nodes.some((node) => node.id === railNodeId(panelId) || node.id === converter.id)
  )
  if (index < 0) return false
  const panel = findPanelById(getProjectElectricalPanels(project), panelId)
  if (!panel) return false
  const chain = findDirectConverterBackupProtection(project, panelId, converter.id)
  // Updated in place: callers keep hold of the stored assembly across this reconcile.
  const assembly = editProjectSupplyAssemblies(project)[index]!
  const previous = { ...assembly }
  const circuitIds = new Set(
    [...panel.circuits, ...panel.protections.flatMap((item) => item.circuits ?? [])].map(
      (circuit) => circuit.id
    )
  )
  let changed = removeOrphanedChains(assembly, circuitIds, converter.id)
  if (chain && !wiresChain(assembly, chain)) {
    rewireChain(assembly, converter, chain, panelId)
    changed = true
  }
  return routeDirectBackupRail(assembly, panelId, chain, previous) || changed
}
