import { findPanelById } from '@/lib/panel/panelTree'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
  selectProjectSupplyAssemblies,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import type { Panel } from '@/types/schema'
import type { OffGridSupplyAssembly, SupplyLoadHandoff } from '@/types/supplyAssembly'
import { deriveHandoffPhaseSupplyPaths } from './phasePaths'

const handoffId = (panelId: string): string => `direct-inverter-panel-backup-${panelId}`
const handoffNodeId = (panelId: string): string => `direct-inverter-panel-handoff-${panelId}`

function directInverter(assembly: OffGridSupplyAssembly) {
  if (
    assembly.presetIntent !== 'grid_connected_storage_branch' ||
    assembly.nodes.some((node) => node.kind === 'changeover-switch')
  ) {
    return undefined
  }
  return assembly.nodes.find(
    (node) => node.kind === 'inverter-unit' && node.symbol === 'inverter'
  )
}

export function canEnableDirectInverterPanelBackup(
  assembly: OffGridSupplyAssembly | undefined
): boolean {
  return Boolean(assembly && directInverter(assembly))
}

/** Materialize a direct inverter backup-output handoff to one main-panel bus. */
export function enableDirectInverterPanelBackup(
  assembly: OffGridSupplyAssembly,
  panelId: string
): boolean {
  const inverter = directInverter(assembly)
  const gridPort = inverter?.ports.find(
    (port) => port.domain === 'AC' && port.role === 'inverter-grid-ac'
  )
  if (!inverter || !gridPort) return false
  const conductors = gridPort.conductors.filter(
    (conductor): conductor is 'L1' | 'L2' | 'L3' | 'N' | 'PE' =>
      conductor !== 'DC+' && conductor !== 'DC-'
  )
  let backupPort = inverter.ports.find((port) => port.role === 'inverter-backup-ac')
  if (!backupPort) {
    backupPort = {
      id: 'backup',
      role: 'inverter-backup-ac',
      domain: 'AC',
      behavior: 'source',
      conductors,
      maxConnections: 'many',
    }
    inverter.ports.push(backupPort)
  }

  const targetNodeId = handoffNodeId(panelId)
  if (!assembly.nodes.some((node) => node.id === targetNodeId)) {
    assembly.nodes.push({
      id: targetNodeId,
      kind: 'panel-handoff',
      symbol: 'panel_distribution',
      label: '',
      properties: {},
      ports: [{
        id: 'in',
        role: 'panel-handoff',
        domain: 'AC',
        behavior: 'sink',
        conductors,
        maxConnections: 1,
      }],
    })
  }
  const connectionId = `${inverter.id}-to-${targetNodeId}`
  if (!assembly.connections.some((connection) => connection.id === connectionId)) {
    assembly.connections.push({
      id: connectionId,
      endpoints: [
        { nodeId: inverter.id, portId: backupPort.id },
        { nodeId: targetNodeId, portId: 'in' },
      ],
      domain: 'AC',
      conductors,
      pathRole: 'inverter-backup-ac',
    })
  }
  if (!assembly.loadHandoffs.some((handoff) => handoff.id === handoffId(panelId))) {
    assembly.loadHandoffs.push({
      id: handoffId(panelId),
      handoffNodeId: targetNodeId,
      target: { kind: 'panel-input', panelId },
      conductors,
    })
  }
  for (const group of assembly.inverterGroups) {
    if (!group.unitNodeIds.includes(inverter.id)) continue
    group.shared.capabilities.supportsBackupSupply = true
    group.shared.capabilities.hasDedicatedBackupAcOutput = true
    group.use.enabledForBackup = true
  }
  return true
}

function retarget(
  handoff: SupplyLoadHandoff,
  target: SupplyLoadHandoff['target']
): boolean {
  if (JSON.stringify(handoff.target) === JSON.stringify(target)) return false
  handoff.target = target
  return true
}

function panelOwnsCircuit(panel: Panel, circuitId: string): boolean {
  return [...panel.circuits, ...panel.protections.flatMap((item) => item.circuits ?? [])].some(
    (circuit) => circuit.id === circuitId
  )
}

/** Drop the direct backup handoff once the supply chain itself reaches the backup rail. */
function removeRedundantBackupHandoff(
  assembly: OffGridSupplyAssembly,
  panelId: string,
  replacement: SupplyLoadHandoff
): boolean {
  const redundant = assembly.loadHandoffs.find((handoff) => handoff.id === handoffId(panelId))
  if (!redundant) return false
  const incoming = (nodeId: string) =>
    assembly.connections.find((connection) => connection.endpoints[1].nodeId === nodeId)
  const cable = incoming(redundant.handoffNodeId)?.wireProperties
  const kept = incoming(replacement.handoffNodeId)
  if (cable && kept && !kept.wireProperties) {
    kept.wireProperties = { ...cable, cable: { ...cable.cable } }
  }
  assembly.loadHandoffs = assembly.loadHandoffs.filter((handoff) => handoff !== redundant)
  assembly.connections = assembly.connections.filter((connection) =>
    connection.endpoints.every((endpoint) => endpoint.nodeId !== redundant.handoffNodeId)
  )
  assembly.nodes = assembly.nodes.filter((node) => node.id !== redundant.handoffNodeId)
  return true
}

/**
 * Keep a main board's direct inverter handoffs on what they physically feed, so each rail of a
 * split board has one supply:
 * - a backup circuit's handoff targets that circuit, never a rail;
 * - the board's own supply chain feeds the backup rail only when it runs from the inverter's
 *   backup output (separate AC ports), and then replaces the direct backup handoff. Otherwise it
 *   passes the grid through to the grid rail.
 * Splitting, joining and AC changes run this. So does loading, which repairs projects in which
 * an earlier split moved both kinds of handoff onto the backup rail.
 */
export function reconcileDirectInverterPanelFeed(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  options: { requireBackupFeed?: boolean } = {}
): boolean {
  const installation = getProjectElectricalInstallation(project)
  const panel = findPanelById(getProjectElectricalPanels(project), panelId)
  if (!installation || !panel || panel.isMain === false) return false
  const grid = panel.busSections?.find((section) => section.role === 'normal')
  const backup = panel.busSections?.find((section) => section.role === 'backup')
  const feeds = (installation.feedTopology?.rootFeeds ?? []).filter(
    (candidate) => candidate.panelId === panelId
  )
  const feed = feeds.find((candidate) => candidate.busSectionId === grid?.id) ?? feeds[0]
  const ownsConverter = feed?.trunkDevices?.some(
    (device) => device.supplyPath === 'converter-branch'
  )
  const onBackupRail = (target: SupplyLoadHandoff['target']) =>
    target.kind === 'panel-bus-input' &&
    target.panelId === panelId &&
    target.busSectionId === backup?.id
  const assemblies = selectProjectSupplyAssemblies(project)
  let changed = false

  for (const assembly of assemblies) {
    if (!directInverter(assembly)) continue
    let leftBackupRail = false
    for (const handoff of assembly.loadHandoffs) {
      const { target } = handoff
      if (target.kind !== 'panel-input' && target.kind !== 'panel-bus-input') continue
      const circuitId = /^converter-backup-load-(.+)$/.exec(handoff.id)?.[1]
      // A backup circuit feeding a sub-panel targets that panel, which never owns the circuit.
      if (target.panelId !== panelId || !circuitId || !panelOwnsCircuit(panel, circuitId)) continue
      leftBackupRail ||= onBackupRail(target)
      changed = retarget(handoff, { kind: 'circuit-input', panelId, circuitId }) || changed
    }

    const rootInputId = `${assembly.id}-root-input-${panelId}`
    if (!grid || !backup) {
      const rootInput = assembly.loadHandoffs.find((handoff) => handoff.id === rootInputId)
      if (rootInput && feed) {
        changed = retarget(rootInput, { kind: 'root-feed', rootFeedId: feed.id }) || changed
      }
      continue
    }

    const backedUp = new Set(
      deriveHandoffPhaseSupplyPaths(assembly, ['L1', 'L2', 'L3'])
        .filter((path) => path.backupConnectionIds.length > 0)
        .map((path) => path.handoffId)
    )
    const supplyChain = assembly.loadHandoffs.filter(
      (handoff) =>
        handoff.id === rootInputId || handoff.id === `${assembly.id}-panel-load-${panelId}`
    )
    for (const handoff of supplyChain) {
      const feedsBackup = backedUp.has(handoff.id)
      leftBackupRail ||= !feedsBackup && onBackupRail(handoff.target)
      const target: SupplyLoadHandoff['target'] = feedsBackup
        ? { kind: 'panel-bus-input', panelId, busSectionId: backup.id }
        : ownsConverter && feed
          ? { kind: 'root-feed', rootFeedId: feed.id }
          : { kind: 'panel-bus-input', panelId, busSectionId: grid.id }
      changed = retarget(handoff, target) || changed
    }

    const backupChain = supplyChain.find((handoff) => backedUp.has(handoff.id))
    if (backupChain) {
      changed = removeRedundantBackupHandoff(assembly, panelId, backupChain) || changed
      continue
    }
    const targetsPanel = assembly.loadHandoffs.some(
      ({ target }) => target.kind !== 'root-feed' && target.panelId === panelId
    )
    const backupRailFed = assemblies.some((candidate) =>
      candidate.loadHandoffs.some((handoff) => onBackupRail(handoff.target))
    )
    if (
      !backupRailFed &&
      (leftBackupRail || (options.requireBackupFeed && targetsPanel)) &&
      enableDirectInverterPanelBackup(assembly, panelId)
    ) {
      const added = assembly.loadHandoffs.find((handoff) => handoff.id === handoffId(panelId))!
      retarget(added, { kind: 'panel-bus-input', panelId, busSectionId: backup.id })
      changed = true
    }
  }
  return changed
}

/** Remove only the direct panel handoff generated when split mode was enabled. */
export function disableDirectInverterPanelBackup(
  assemblies: OffGridSupplyAssembly[],
  panelId: string
): void {
  const targetHandoffId = handoffId(panelId)
  const targetNodeId = handoffNodeId(panelId)
  for (const assembly of assemblies) {
    if (!assembly.loadHandoffs.some((handoff) => handoff.id === targetHandoffId)) continue
    assembly.loadHandoffs = assembly.loadHandoffs.filter(
      (handoff) => handoff.id !== targetHandoffId
    )
    assembly.connections = assembly.connections.filter(
      (connection) => !connection.endpoints.some((endpoint) => endpoint.nodeId === targetNodeId)
    )
    assembly.nodes = assembly.nodes.filter((node) => node.id !== targetNodeId)
    if (!assembly.connections.some((connection) => connection.pathRole === 'inverter-backup-ac')) {
      for (const node of assembly.nodes) {
        if (node.kind === 'inverter-unit') {
          node.ports = node.ports.filter((port) => port.role !== 'inverter-backup-ac')
        }
      }
      for (const group of assembly.inverterGroups) group.use.enabledForBackup = false
    }
  }
}
