import { emitDomainEvent } from '@/lib/domainEvents'
import { ensureInstallationFeedTopology } from '@/lib/feedTopology'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
  editProjectSupplyAssemblies,
  selectProjectSupplyAssemblies,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { findPanelById } from '@/lib/panel/panelTree'
import { mergeDroppedFeeds } from './mergeDroppedFeeds'
import type { Panel, PanelBusSection, TrunkDevice } from '@/types/schema'
import type { OffGridSupplyAssembly } from '@/types/supplyAssembly'
import { deriveHandoffPhaseSupplyPaths } from '@/lib/supplyAssembly/phasePaths'
import { getInstallationPhases } from '@/lib/wires/phaseAssignment'
import {
  canEnableDirectInverterPanelBackup,
  disableDirectInverterPanelBackup,
  enableDirectInverterPanelBackup,
  reconcileDirectInverterPanelFeed,
} from '@/lib/supplyAssembly/directInverterPanelBackup'
import { reconcileDirectBackupRailFeed } from '@/lib/supplyAssembly/directBackupRailFeed'
import {
  buildDirectConverterSupplyAssembly,
  reconcileChangeoverSupplyAssembly,
  reconcileDirectConverterDcDevices,
  reconcileInverterUnitMultiplier,
  reconcileSupplyAssemblyBranchProtections,
  reconcileSupplyAssemblyAcConductorFlow,
} from '@/lib/supplyAssembly/editorIntegration'
import { getDefaultSupplyConverterAcPhaseAssignment } from '@/lib/supplyAssembly/supplyConverterPhases'
import { generateId } from '@/utils/id'
import {
  getPrimaryPanelBusSectionId,
  hasExplicitPanelBusSections,
  isBackupLineBusItem,
} from './panelBusSections'
import {
  getPanelBusFeedItems,
  getPanelBusFeedRange,
  getPanelBusItemSectionId,
  getPanelBusItemMembers,
  type PanelBusFeedScope,
} from './panelBusFeedDrop'
import { resolveAssemblyPanelInput } from '@/lib/supplyAssembly/electricalTopology'
import { keepChangeoverNormalHandoffsOnNormalRail } from './panelBusSectionSupply'

export type PanelFeedOrganization = 'single' | 'split-switchable' | 'split-backup'
export type PanelBusFeedKind = 'grid' | 'backup'

export function gridBusSectionId(panelId: string): string {
  return `bus-grid-${panelId}`
}

export function backupBusSectionId(panelId: string): string {
  return `bus-backup-${panelId}`
}

function assemblyRootFeedTargetsPanel(
  project: ProjectWithOptionalV2Electrical,
  rootFeedId: string,
  panelId: string,
): boolean {
  const installation = getProjectElectricalInstallation(project)
  if (!installation) return false
  return ensureInstallationFeedTopology(
    installation,
    getProjectElectricalPanels(project),
  ).rootFeeds.some((feed) => feed.id === rootFeedId && feed.panelId === panelId)
}

function assemblyAttachmentTargetsPanel(
  project: ProjectWithOptionalV2Electrical,
  attachment:
    | OffGridSupplyAssembly['incomingAttachment']
    | OffGridSupplyAssembly['loadHandoffs'][number]['target'],
  panelId: string,
): boolean {
  if (
    (attachment.kind === 'panel-input' ||
      attachment.kind === 'panel-bus-input' ||
      attachment.kind === 'circuit-input') &&
    attachment.panelId === panelId
  ) {
    return true
  }
  return (
    attachment.kind === 'root-feed' &&
    assemblyRootFeedTargetsPanel(project, attachment.rootFeedId, panelId)
  )
}

function assemblyTargetsPanel(
  project: ProjectWithOptionalV2Electrical,
  assembly: OffGridSupplyAssembly,
  panelId: string,
): boolean {
  if (
    assemblyAttachmentTargetsPanel(project, assembly.incomingAttachment, panelId)
  ) {
    return true
  }
  return assembly.loadHandoffs.some(
    (handoff) => assemblyAttachmentTargetsPanel(project, handoff.target, panelId)
  )
}

export function findPanelSupplyAssembly(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): OffGridSupplyAssembly | undefined {
  return selectProjectSupplyAssemblies(project).find((assembly) =>
    assemblyTargetsPanel(project, assembly, panelId)
  )
}

export function panelHasModularChangeover(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): boolean {
  return Boolean(
    findPanelSupplyAssembly(project, panelId)?.nodes.some(
      (node) => node.kind === 'changeover-switch'
    )
  )
}

export function panelHasBackupOutput(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): boolean {
  const installation = getProjectElectricalInstallation(project)
  const assembly = findPanelSupplyAssembly(project, panelId)
  if (!installation || !assembly) return false
  const panelHandoffIds = new Set(
    assembly.loadHandoffs
      .filter((handoff) =>
        assemblyAttachmentTargetsPanel(project, handoff.target, panelId),
      )
      .map((handoff) => handoff.id)
  )
  if (panelHandoffIds.size === 0) return false
  const presentLinePhases = getInstallationPhases(installation.nominalVoltage.system).filter(
    (phase): phase is 'L1' | 'L2' | 'L3' =>
      phase === 'L1' || phase === 'L2' || phase === 'L3'
  )
  return deriveHandoffPhaseSupplyPaths(assembly, presentLinePhases).some(
    (path) => panelHandoffIds.has(path.handoffId) && path.backupConnectionIds.length > 0
  )
}

/** A direct grid-isolated inverter needs separate grid and backup panel buses. */
export function panelRequiresSplitFeed(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): boolean {
  return Boolean(
    !panelHasModularChangeover(project, panelId) &&
      findPanelSupplyAssembly(project, panelId)?.nodes.some(
        (node) =>
          node.kind === 'inverter-unit' && node.properties.gridInputConnected === false
      )
  )
}

/** True when split mode already works or a direct inverter can gain a panel backup handoff. */
export function panelCanConfigureBackupOutput(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): boolean {
  return (
    panelHasBackupOutput(project, panelId) ||
    canEnableDirectInverterPanelBackup(findPanelSupplyAssembly(project, panelId))
  )
}

/** Create the smallest editable topology that can feed a dedicated backup bus. */
function ensureMinimalDirectInverterAssembly(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): OffGridSupplyAssembly | undefined {
  const existing = findPanelSupplyAssembly(project, panelId)
  if (existing) return existing
  const installation = getProjectElectricalInstallation(project)
  const panels = getProjectElectricalPanels(project)
  const panel = findPanelById(panels, panelId)
  if (!installation || !panel || panel.isMain === false) return undefined

  const topology = ensureInstallationFeedTopology(installation, panels)
  const rootFeed = topology.rootFeeds.find((feed) => feed.panelId === panelId)
  if (!rootFeed) return undefined
  const devices = rootFeed.trunkDevices ?? (rootFeed.trunkDevices = [])
  let inverter = devices.find(
    (device) => device.symbol === 'inverter' && device.supplyPath === 'converter-branch'
  )
  if (!inverter) {
    inverter = {
      id: generateId(),
      type: 'conversion',
      symbol: 'inverter',
      label: '',
      trunkPosition: 0,
      supplyPath: 'converter-branch',
      conversionProps: {
        acPhaseAssignment: getDefaultSupplyConverterAcPhaseAssignment(
          installation.nominalVoltage.system
        ),
      },
    } satisfies TrunkDevice
    devices.unshift(inverter)
    devices.forEach((device, index) => {
      device.trunkPosition = index
    })
  }

  const assembly = buildDirectConverterSupplyAssembly(project, panelId, inverter)
  editProjectSupplyAssemblies(project).push(assembly)
  emitDomainEvent({ type: 'supplyAssemblyCreated', assembly, source: 'panel_feed_organization' })
  return assembly
}

/** Collapse impossible split-bus state after destructive supply-assembly edits. */
export function reconcileInvalidPanelFeedOrganizationsInProject(
  project: ProjectWithOptionalV2Electrical
): boolean {
  let changed = false
  const installation = getProjectElectricalInstallation(project)
  const presentLinePhases = installation
    ? getInstallationPhases(installation.nominalVoltage.system).filter(
        (phase): phase is 'L1' | 'L2' | 'L3' =>
          phase === 'L1' || phase === 'L2' || phase === 'L3'
      )
    : []
  const multiplierChangedPanels = new Set<string>()
  if (installation) {
    const topology = ensureInstallationFeedTopology(
      installation,
      getProjectElectricalPanels(project)
    )
    for (const feed of topology.rootFeeds) {
      if (reconcileDirectConverterDcDevices(project, feed.panelId)) changed = true
      if (reconcileSupplyAssemblyBranchProtections(project, feed.panelId)) changed = true
      for (const device of feed.trunkDevices ?? []) {
        if (
          device.symbol === 'inverter' &&
          reconcileInverterUnitMultiplier(project, device)
        ) {
          multiplierChangedPanels.add(feed.panelId)
          changed = true
        }
      }
      if (reconcileSupplyAssemblyAcConductorFlow(project, feed.panelId)) changed = true
    }
    for (const feed of topology.rootFeeds) {
      for (const device of feed.trunkDevices ?? []) {
        if (
          device.symbol === 'source_changeover' &&
          reconcileChangeoverSupplyAssembly(project, device)
        ) {
          changed = true
        }
      }
    }
  }
  for (const panel of getProjectElectricalPanels(project)) {
    let repairedPanelHandoff = false
    if (panel.isMain !== false && hasExplicitPanelBusSections(panel)) {
      const backupSection = panel.busSections?.find((section) => section.role === 'backup')
      if (backupSection && presentLinePhases.length > 0) {
        for (const assembly of editProjectSupplyAssemblies(project)) {
          const backedUpHandoffIds = new Set(
            deriveHandoffPhaseSupplyPaths(assembly, presentLinePhases)
              .filter((path) => path.backupConnectionIds.length > 0)
              .map((path) => path.handoffId)
          )
          assembly.loadHandoffs = assembly.loadHandoffs.map((handoff) => {
            if (
              !backedUpHandoffIds.has(handoff.id) ||
              handoff.target.kind !== 'panel-input' ||
              handoff.target.panelId !== panel.id
            ) {
              return handoff
            }
            repairedPanelHandoff = true
            return {
              ...handoff,
              target: {
                kind: 'panel-bus-input' as const,
                panelId: panel.id,
                busSectionId: backupSection.id,
              },
            }
          })
        }
      }
    }
    changed = repairedPanelHandoff || changed
    changed = keepChangeoverNormalHandoffsOnNormalRail(editProjectSupplyAssemblies(project), panel) || changed
    changed = reconcileDirectInverterPanelFeed(project, panel.id) || changed
    changed = reconcileDirectBackupRailFeed(project, panel.id) || changed
    if (
      panel.isMain !== false &&
      hasExplicitPanelBusSections(panel) &&
      !panelHasBackupOutput(project, panel.id)
    ) {
      changed = setPanelFeedOrganizationInProject(project, panel.id, 'single') || changed
    }
    if (
      (repairedPanelHandoff || multiplierChangedPanels.has(panel.id)) &&
      panel.isMain !== false &&
      hasExplicitPanelBusSections(panel)
    ) {
      syncPanelBackupBusPhaseOrderInProject(project, panel.id)
    }
  }
  return changed
}

export function getPanelFeedOrganization(
  project: ProjectWithOptionalV2Electrical,
  panel: Panel
): PanelFeedOrganization {
  if (!hasExplicitPanelBusSections(panel) || panel.busSections!.length < 2) return 'single'
  return panelHasModularChangeover(project, panel.id) ? 'split-switchable' : 'split-backup'
}

function ensureFeedSections(panel: Panel): {
  grid: PanelBusSection
  backup: PanelBusSection
} {
  const gridId = gridBusSectionId(panel.id)
  const backupId = backupBusSectionId(panel.id)
  const existing = panel.busSections ?? []
  const grid = existing.find((section) => section.id === gridId) ?? {
    id: gridId,
    label: 'Grid',
    role: 'normal' as const,
  }
  const backup = existing.find((section) => section.id === backupId) ?? {
    id: backupId,
    label: 'Backup',
    role: 'backup' as const,
  }
  panel.busSections = [grid, backup]
  panel.primaryBusSectionId = gridId
  return { grid, backup }
}

/** Breakers on the inverter's backup line always go with `backupLineSectionId`. */
function assignAllTopLevelItems(
  panel: Panel,
  busSectionId: string,
  backupLineSectionId: string,
): void {
  const sectionFor = (type: 'circuit' | 'protection', id: string) =>
    isBackupLineBusItem(panel, { type, id }) ? backupLineSectionId : busSectionId
  for (const protection of panel.protections) {
    protection.busSectionId = sectionFor('protection', protection.id)
  }
  for (const circuit of panel.circuits) {
    if (circuit.code !== 'PANEL') circuit.busSectionId = sectionFor('circuit', circuit.id)
  }
}

/** Keep items on their rail when a split stored with other section ids gets the canonical ones. */
function remapBusSectionIds(
  panel: Panel,
  previous: readonly PanelBusSection[],
  grid: PanelBusSection,
  backup: PanelBusSection,
): void {
  const nextId = (id: string) => {
    const section = previous.find((candidate) => candidate.id === id)
    return section ? (section.role === 'backup' ? backup.id : grid.id) : id
  }
  for (const item of [...panel.protections, ...panel.circuits]) {
    if (item.busSectionId) item.busSectionId = nextId(item.busSectionId)
  }
  if (panel.defaultBusSectionId) panel.defaultBusSectionId = nextId(panel.defaultBusSectionId)
}

function retargetPanelAssemblyHandoffs(
  project: ProjectWithOptionalV2Electrical,
  assemblies: OffGridSupplyAssembly[],
  panelId: string,
  busSectionId: string | undefined
): void {
  for (const assembly of assemblies) {
    if (!assemblyTargetsPanel(project, assembly, panelId)) continue
    assembly.loadHandoffs = assembly.loadHandoffs.map((handoff) => {
      // A circuit handoff feeds that circuit; on a rail it would supply the rail a second time.
      if (
        handoff.target.kind === 'circuit-input' ||
        !assemblyAttachmentTargetsPanel(project, handoff.target, panelId)
      ) {
        return handoff
      }
      return {
        ...handoff,
        target: busSectionId
          ? { kind: 'panel-bus-input' as const, panelId, busSectionId }
          : { kind: 'panel-input' as const, panelId },
      }
    })
  }
}

/** Keep the busbar rotation hint aligned with the actual inverter-backed handoff. */
export function syncPanelBackupBusPhaseOrderInProject(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): boolean {
  const installation = getProjectElectricalInstallation(project)
  const panel = findPanelById(getProjectElectricalPanels(project), panelId)
  const backupSection = panel?.busSections?.find((section) => section.role === 'backup')
  const assembly = panel ? findPanelSupplyAssembly(project, panelId) : undefined
  const handoff = assembly?.loadHandoffs.find(
    (candidate) =>
      candidate.target.kind === 'panel-bus-input' &&
      candidate.target.panelId === panelId &&
      candidate.target.busSectionId === backupSection?.id
  )
  if (!installation || !panel || !backupSection || !assembly || !handoff) return false
  const presentLinePhases = getInstallationPhases(installation.nominalVoltage.system).filter(
    (phase): phase is 'L1' | 'L2' | 'L3' =>
      phase === 'L1' || phase === 'L2' || phase === 'L3'
  )
  const nextOrder = deriveHandoffPhaseSupplyPaths(assembly, presentLinePhases)
    .filter(
      (path) => path.handoffId === handoff.id && path.backupConnectionIds.length > 0
    )
    .map((path) => path.phase)
  if (nextOrder.length === 0) return false
  if (
    backupSection.phaseOrder?.length === nextOrder.length &&
    backupSection.phaseOrder.every((phase, index) => phase === nextOrder[index])
  ) {
    return false
  }
  backupSection.phaseOrder = nextOrder
  return true
}

/** Mutates one project draft; callers provide history/dirty-state handling. */
export function setPanelFeedOrganizationInProject(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  organization: PanelFeedOrganization
): boolean {
  if (!applyPanelFeedOrganization(project, panelId, organization)) return false
  reconcileConverterInputChangeover(project, panelId)
  return true
}

/**
 * A changeover whose port 1 is requested from the inverter grid-input leg only gets that tap
 * on a split-switchable panel. Rebuild its graph when the organization changes, so the stored
 * graph matches the drawing (and what a reload derives) in both directions.
 */
function reconcileConverterInputChangeover(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): void {
  const installation = getProjectElectricalInstallation(project)
  const changeover = (installation?.feedTopology?.rootFeeds ?? [])
    .filter((feed) => feed.panelId === panelId)
    .flatMap((feed) => feed.trunkDevices ?? [])
    .find(
      (device) =>
        device.symbol === 'source_changeover' &&
        device.changeoverGridSource === 'converter-input'
    )
  if (!changeover) return
  reconcileSupplyAssemblyBranchProtections(project, panelId)
  reconcileChangeoverSupplyAssembly(project, changeover)
}

function applyPanelFeedOrganization(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  organization: PanelFeedOrganization
): boolean {
  const panels = getProjectElectricalPanels(project)
  const panel = findPanelById(panels, panelId)
  const installation = getProjectElectricalInstallation(project)
  if (!panel || !installation || panel.isMain === false) return false
  const assemblies = editProjectSupplyAssemblies(project)

  if (organization === 'single') {
    if (panelRequiresSplitFeed(project, panelId)) return false
    const primaryId = getPrimaryPanelBusSectionId(panel)
    for (const protection of panel.protections) delete protection.busSectionId
    for (const circuit of panel.circuits) delete circuit.busSectionId
    delete panel.busSections
    delete panel.primaryBusSectionId
    delete panel.defaultBusSectionId
    const topology = ensureInstallationFeedTopology(installation, panels)
    const panelFeeds = topology.rootFeeds.filter((feed) => feed.panelId === panelId)
    const keep = panelFeeds.find((feed) => feed.busSectionId === primaryId) ?? panelFeeds[0]
    if (keep) delete keep.busSectionId
    topology.rootFeeds = topology.rootFeeds.filter(
      (feed) => feed.panelId !== panelId || feed === keep
    )
    if (keep) mergeDroppedFeeds(project, keep, panelFeeds.filter((feed) => feed !== keep))
    retargetPanelAssemblyHandoffs(project, assemblies, panelId, undefined)
    disableDirectInverterPanelBackup(assemblies, panelId)
    reconcileDirectInverterPanelFeed(project, panelId)
    return true
  }

  const expected = panelHasModularChangeover(project, panelId) ? 'split-switchable' : 'split-backup'
  let directAssembly = findPanelSupplyAssembly(project, panelId)
  if (organization === 'split-backup' && !directAssembly) {
    directAssembly = ensureMinimalDirectInverterAssembly(project, panelId)
  }
  if (
    organization !== expected ||
    (!panelHasBackupOutput(project, panelId) &&
      (!directAssembly || !enableDirectInverterPanelBackup(directAssembly, panelId)))
  ) {
    return false
  }

  // Re-applying an existing split must leave every item on the rail the user put it on.
  const previousSections = (panel.busSections?.length ?? 0) > 1 ? [...panel.busSections!] : undefined
  const { grid, backup } = ensureFeedSections(panel)
  const panelAssembly = findPanelSupplyAssembly(project, panelId)
  const backupHandoff = panelAssembly?.loadHandoffs.find(
    (handoff) =>
      (handoff.target.kind === 'panel-input' || handoff.target.kind === 'panel-bus-input') &&
      handoff.target.panelId === panelId
  )
  const backupLinePhases = backupHandoff?.conductors.filter(
    (conductor): conductor is 'L1' | 'L2' | 'L3' =>
      conductor === 'L1' || conductor === 'L2' || conductor === 'L3'
  )
  if (backupLinePhases?.length) backup.phaseOrder = [...new Set(backupLinePhases)]
  if (previousSections) {
    remapBusSectionIds(panel, previousSections, grid, backup)
  } else if (organization === 'split-switchable') {
    assignAllTopLevelItems(panel, backup.id, backup.id)
  } else {
    assignAllTopLevelItems(panel, grid.id, backup.id)
    panel.defaultBusSectionId = grid.id
  }
  const topology = ensureInstallationFeedTopology(installation, panels)
  const panelFeeds = topology.rootFeeds.filter((feed) => feed.panelId === panelId)
  const gridFeed = panelFeeds[0]
  if (gridFeed) gridFeed.busSectionId = grid.id
  retargetPanelAssemblyHandoffs(project, assemblies, panelId, backup.id)
  keepChangeoverNormalHandoffsOnNormalRail(assemblies, panel)
  reconcileDirectInverterPanelFeed(project, panelId, { requireBackupFeed: true })
  reconcileDirectBackupRailFeed(project, panelId)
  syncPanelBackupBusPhaseOrderInProject(project, panelId)
  return true
}

export function getPanelBusFeedKind(panel: Panel, busSectionId: string): PanelBusFeedKind {
  const section = panel.busSections?.find((candidate) => candidate.id === busSectionId)
  return section?.role === 'backup' ? 'backup' : 'grid'
}

/** Switch the items `getPanelBusFeedRange` names to the dropped feed. */
export function applyPanelBusFeedBoundary(
  panel: Panel,
  kind: PanelBusFeedKind,
  mainBusInsertIndex: number,
  scope?: PanelBusFeedScope
): boolean {
  if (!hasExplicitPanelBusSections(panel)) return false
  const sectionId = kind === 'backup' ? backupBusSectionId(panel.id) : gridBusSectionId(panel.id)
  if (!panel.busSections!.some((section) => section.id === sectionId)) return false
  const { start, end } = getPanelBusFeedRange(panel, mainBusInsertIndex, scope)
  const items = getPanelBusFeedItems(panel)
  let changed = false
  for (const item of items.slice(start, end)) {
    if (getPanelBusItemSectionId(panel, item) === sectionId) continue
    for (const member of getPanelBusItemMembers(panel, item)) member.busSectionId = sectionId
    changed = true
  }
  // A drop that leaves the whole board on one feed also decides where an emptied board starts.
  if (
    panel.defaultBusSectionId !== sectionId &&
    items.every((item) => getPanelBusItemSectionId(panel, item) === sectionId)
  ) {
    panel.defaultBusSectionId = sectionId
    changed = true
  }
  return changed
}

/** A backup feed on another board needs the supply's owner to show the backup rail too. */
function splitSupplyOwnerPanel(project: ProjectWithOptionalV2Electrical, panelId: string): boolean {
  const assembly = findPanelSupplyAssembly(project, panelId)
  const ownerId = assembly
    ? resolveAssemblyPanelInput(project, assembly.incomingAttachment)?.panelId
    : undefined
  const owner =
    ownerId && ownerId !== panelId
      ? findPanelById(getProjectElectricalPanels(project), ownerId)
      : undefined
  // Behind a changeover the owner's circuits are already switched; splitting is the user's call.
  if (!owner || owner.isMain === false || hasExplicitPanelBusSections(owner) ||
      panelHasModularChangeover(project, owner.id)) {
    return false
  }
  return setPanelFeedOrganizationInProject(project, owner.id, 'split-backup')
}

/** Enable the topology-compatible split mode on first use, then assign the dropped feed. */
export function applyPanelBusFeedBoundaryInProject(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  kind: PanelBusFeedKind,
  mainBusInsertIndex: number,
  scope?: PanelBusFeedScope,
): boolean {
  const panel = findPanelById(getProjectElectricalPanels(project), panelId)
  if (!panel) return false
  let changed = false
  if (!hasExplicitPanelBusSections(panel)) {
    // Dropping either feed marker onto an unsplit bus is an explicit split action. The
    // dropped marker's side is assigned below; seed the rest of the bus on the opposite side.
    changed = setPanelFeedOrganizationInProject(
      project,
      panelId,
      panelHasModularChangeover(project, panelId) ? 'split-switchable' : 'split-backup',
    )
    if (!changed) return false
    const grid = gridBusSectionId(panel.id)
    const backup = backupBusSectionId(panel.id)
    assignAllTopLevelItems(panel, kind === 'backup' ? grid : backup, backup)
  }
  changed = applyPanelBusFeedBoundary(panel, kind, mainBusInsertIndex, scope) || changed
  if (kind === 'backup') changed = splitSupplyOwnerPanel(project, panelId) || changed
  return changed
}
