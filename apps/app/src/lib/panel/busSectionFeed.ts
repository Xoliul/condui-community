/** What feeds a board's busbar: grid or backup, and which rail of which supply. */
import { findProtectionSupplyingPanel } from '@/lib/eendraad/projectElectricalDomain'
import { isSupplyTransformer } from '@/lib/electrical/supplyTransformer'
import { getPanelFeedProjection } from '@/lib/feedTopology'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
  selectProjectSupplyAssemblies,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { deriveHandoffPhaseSupplyPaths } from '@/lib/supplyAssembly/phasePaths'
import { getInstallationPhases } from '@/lib/wires/phaseAssignment'
import type { Installation, Panel } from '@/types/schema'
import type { OffGridSupplyAssembly, SupplyAttachmentRef } from '@/types/supplyAssembly'
import {
  getCircuitBusSectionId,
  getPrimaryPanelBusSectionId,
  hasExplicitPanelBusSections,
} from './panelBusSections'
import { findPanelById } from './panelTree'

export interface BusSectionFeed {
  kind: 'grid' | 'backup'
  /** The main board whose supply frame holds the rail. */
  ownerPanelId: string
  railBusSectionId: string
  /** The supply has a changeover, so its backup rail is the switched one. */
  switched: boolean
}

export interface BusFeedSources {
  panels: Panel[]
  installation: Installation | undefined
  supplyAssemblies: readonly OffGridSupplyAssembly[]
}

function attachmentPanelId(
  sources: BusFeedSources,
  attachment: SupplyAttachmentRef
): string | undefined {
  if (attachment.kind === 'root-feed') {
    return sources.installation?.feedTopology?.rootFeeds.find(
      (feed) => feed.id === attachment.rootFeedId
    )?.panelId
  }
  return 'panelId' in attachment ? attachment.panelId : undefined
}

function findAssembly(
  sources: BusFeedSources,
  panelId: string
): OffGridSupplyAssembly | undefined {
  return sources.supplyAssemblies.find(
    (assembly) =>
      attachmentPanelId(sources, assembly.incomingAttachment) === panelId ||
      assembly.loadHandoffs.some(
        (handoff) => attachmentPanelId(sources, handoff.target) === panelId
      )
  )
}

/** A board that only has the site's transformer in common hangs on the first main board's frame. */
function isBehindSharedTransformer(sources: BusFeedSources, panel: Panel): boolean {
  if (!sources.installation) return false
  const projection = getPanelFeedProjection(sources.installation, sources.panels, panel)
  if (!projection?.devices.some(isSupplyTransformer)) return false
  const own = projection.devices.slice(projection.sharedDeviceCount)
  return (
    own.findIndex((device) => device.supplyPanelInput) <= 0 &&
    !own.some(
      (device) =>
        device.symbol === 'source_changeover' ||
        device.supplyPath === 'converter-branch' ||
        device.supplyPath === 'backup'
    )
  )
}

function supplyOwner(
  sources: BusFeedSources,
  panel: Panel,
  assembly: OffGridSupplyAssembly | undefined
): Panel {
  const isMainBoard = (candidate: Panel) => candidate.isMain !== false
  if (assembly) {
    const ownerId = attachmentPanelId(sources, assembly.incomingAttachment)
    return (
      sources.panels.find((candidate) => candidate.id === ownerId && isMainBoard(candidate)) ?? panel
    )
  }
  return isBehindSharedTransformer(sources, panel)
    ? (sources.panels.find(isMainBoard) ?? panel)
    : panel
}

function handoffHasBackup(
  sources: BusFeedSources,
  assembly: OffGridSupplyAssembly,
  panelId: string
): boolean {
  const handoffIds = new Set(
    assembly.loadHandoffs
      // A handoff to one backup circuit does not feed the board.
      .filter(
        (handoff) =>
          handoff.target.kind !== 'circuit-input' &&
          attachmentPanelId(sources, handoff.target) === panelId
      )
      .map((handoff) => handoff.id)
  )
  const phases = getInstallationPhases(
    sources.installation?.nominalVoltage.system ?? '1N~'
  ).filter((phase): phase is 'L1' | 'L2' | 'L3' => phase !== 'N' && phase !== 'PE')
  return deriveHandoffPhaseSupplyPaths(assembly, phases).some(
    (path) => handoffIds.has(path.handoffId) && path.backupConnectionIds.length > 0
  )
}

function railFor(owner: Panel, kind: BusSectionFeed['kind']): string {
  const role = kind === 'backup' ? 'backup' : 'normal'
  return (
    (hasExplicitPanelBusSections(owner)
      ? owner.busSections?.find((section) => section.role === role)?.id
      : undefined) ?? getPrimaryPanelBusSectionId(owner)
  )
}

function mainBoardFeed(
  sources: BusFeedSources,
  panel: Panel,
  busSectionId: string | undefined
): BusSectionFeed {
  const assembly = findAssembly(sources, panel.id)
  const owner = supplyOwner(sources, panel, assembly)
  const sectionId = busSectionId ?? getPrimaryPanelBusSectionId(panel)
  let kind: BusSectionFeed['kind'] = 'grid'
  if (hasExplicitPanelBusSections(panel)) {
    const section = panel.busSections?.find((candidate) => candidate.id === sectionId)
    kind = section?.role === 'backup' ? 'backup' : 'grid'
  } else if (assembly && handoffHasBackup(sources, assembly, panel.id)) {
    kind = 'backup'
  }
  return {
    kind,
    ownerPanelId: owner.id,
    railBusSectionId: railFor(owner, kind),
    switched: Boolean(assembly?.nodes.some((node) => node.kind === 'changeover-switch')),
  }
}

/**
 * A secondary board takes the feed of the main-board rail its feeder hangs on; null when nothing
 * feeds it.
 */
export function resolveBusSectionFeedFrom(
  sources: BusFeedSources,
  panelId: string,
  busSectionId?: string,
  visited: Set<string> = new Set()
): BusSectionFeed | null {
  const panel = findPanelById(sources.panels, panelId)
  if (!panel || visited.has(panelId)) return null
  if (panel.isMain !== false) return mainBoardFeed(sources, panel, busSectionId)
  visited.add(panelId)
  const feeder = findProtectionSupplyingPanel(sources.panels, panelId)
  if (!feeder) return null
  const circuit = feeder.protection.circuits?.[0]
  const feed = resolveBusSectionFeedFrom(
    sources,
    feeder.panel.id,
    getCircuitBusSectionId(feeder.panel, circuit ?? {}, feeder.protection),
    visited
  )
  if (!feed || circuit?.supplySource?.kind !== 'converter-backup') return feed
  const owner = findPanelById(sources.panels, feed.ownerPanelId)
  return owner ? { ...feed, kind: 'backup', railBusSectionId: railFor(owner, 'backup') } : feed
}

export function resolveBusSectionFeed(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  busSectionId?: string
): BusSectionFeed | null {
  return resolveBusSectionFeedFrom(
    {
      panels: getProjectElectricalPanels(project),
      installation: getProjectElectricalInstallation(project),
      supplyAssemblies: selectProjectSupplyAssemblies(project),
    },
    panelId,
    busSectionId
  )
}
