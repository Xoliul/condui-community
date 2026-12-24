import type { Installation, Panel, RootPanelFeedPath } from '@/types/schema'
import type { OffGridSupplyAssembly, SupplyLoadHandoff } from '@/types/supplyAssembly'
import { getPrimaryPanelBusSectionId } from './panelBusSections'

export type PanelBusSectionSupplyInput =
  | { kind: 'root-feed'; rootFeed: RootPanelFeedPath }
  | {
      kind: 'supply-assembly-handoff'
      assembly: OffGridSupplyAssembly
      handoff: SupplyLoadHandoff
    }

export interface ResolvedPanelBusSectionSupply {
  panelId: string
  busSectionId: string
  status: 'unfed' | 'single' | 'multiple'
  inputs: PanelBusSectionSupplyInput[]
}

/** A root feed containing only panel-side devices carries an assembly handoff. */
export function isPanelInputCarrierRootFeed(rootFeed: RootPanelFeedPath): boolean {
  return (rootFeed.trunkDevices ?? []).every((device) => device.supplyPanelInput === true)
}

export function isChangeoverNormalHandoffRecord(
  assembly: OffGridSupplyAssembly,
  handoff: SupplyLoadHandoff
): boolean {
  return handoff.id === `${assembly.id}-normal-handoff-record`
}

/**
 * A changeover's normal handoff is the grid rail's own input. Moving a board's handoffs to its backup
 * rail must leave it behind, or that rail has two supplies and the project cannot be exported.
 * Also repairs a stored handoff that already sits on the backup rail.
 */
export function keepChangeoverNormalHandoffsOnNormalRail(
  assemblies: OffGridSupplyAssembly[],
  panel: Panel
): boolean {
  const normal = panel.busSections?.find((section) => section.role === 'normal')
  const backup = panel.busSections?.find((section) => section.role === 'backup')
  if (!normal || !backup) return false
  let changed = false
  for (const assembly of assemblies) {
    assembly.loadHandoffs = assembly.loadHandoffs.map((handoff) => {
      const { target } = handoff
      if (
        !isChangeoverNormalHandoffRecord(assembly, handoff) ||
        target.kind !== 'panel-bus-input' ||
        target.panelId !== panel.id ||
        target.busSectionId !== backup.id
      ) {
        return handoff
      }
      changed = true
      return { ...handoff, target: { ...target, busSectionId: normal.id } }
    })
  }
  return changed
}

/**
 * The switched root-feed graph mirrors its normal-bus feed twice: once as the
 * root-feed carrier for ordered one-wire devices and once as the generated
 * normal handoff in the supply assembly. Those records describe one physical
 * input, not two independent supplies. Keep the exception narrow so a stale
 * handoff left behind after deleting the changeover is still detectable.
 */
export function isGeneratedChangeoverNormalHandoff(
  assembly: OffGridSupplyAssembly,
  handoff: SupplyLoadHandoff,
  panel: Panel,
  busSectionId: string
): boolean {
  return (
    isChangeoverNormalHandoffRecord(assembly, handoff) &&
    handoff.target.kind === 'panel-bus-input' &&
    handoff.target.panelId === panel.id &&
    handoff.target.busSectionId === busSectionId &&
    panel.busSections?.some(
      (section) => section.id === busSectionId && section.role === 'normal'
    ) === true &&
    assembly.nodes.some((node) => node.kind === 'changeover-switch')
  )
}

/**
 * An assembly attached at a panel's input draws from the grid that feeds that panel. Without a
 * changeover, its generated grid-bypass fan-out back to the panel's normal bus is that same grid
 * input seen from the assembly graph, so it mirrors the panel's root feed instead of adding a
 * second supply. Only a pure utility bypass qualifies: any device or inverter in the path is a
 * real second source and stays detectable.
 */
export function isGeneratedGridBypassMirrorHandoff(
  assembly: OffGridSupplyAssembly,
  handoff: SupplyLoadHandoff,
  panel: Panel,
  busSectionId: string
): boolean {
  if (assembly.nodes.some((node) => node.kind === 'changeover-switch')) return false
  const incoming = assembly.incomingAttachment
  if (
    (incoming.kind !== 'panel-input' && incoming.kind !== 'panel-bus-input') ||
    incoming.panelId !== panel.id
  ) {
    return false
  }
  if (
    handoff.id !== `${assembly.id}-panel-load-${panel.id}` ||
    handoff.handoffNodeId !== `${assembly.id}-panel-handoff-${panel.id}` ||
    !handoffTargetsSection(handoff, panel, busSectionId) ||
    panel.busSections?.some((section) => section.id === busSectionId && section.role !== 'normal')
  ) {
    return false
  }
  const feeding = assembly.connections.filter(
    (connection) => connection.endpoints[1].nodeId === handoff.handoffNodeId
  )
  return (
    feeding.length > 0 &&
    feeding.every(
      (connection) =>
        connection.pathRole === 'grid-only-bypass-ac' &&
        assembly.nodes.some(
          (node) => node.id === connection.endpoints[0].nodeId && node.kind === 'utility-source'
        )
    )
  )
}

function handoffTargetsSection(
  handoff: SupplyLoadHandoff,
  panel: Panel,
  busSectionId: string
): boolean {
  if (handoff.target.kind === 'panel-bus-input') {
    return handoff.target.panelId === panel.id && handoff.target.busSectionId === busSectionId
  }
  return (
    handoff.target.kind === 'panel-input' &&
    handoff.target.panelId === panel.id &&
    getPrimaryPanelBusSectionId(panel) === busSectionId
  )
}

/** Reverse-index the persisted feeds and graph handoffs targeting one panel bus section. */
export function resolvePanelBusSectionSupply(
  installation: Installation | undefined,
  assemblies: readonly OffGridSupplyAssembly[],
  panel: Panel,
  busSectionId: string = getPrimaryPanelBusSectionId(panel)
): ResolvedPanelBusSectionSupply {
  const inputs: PanelBusSectionSupplyInput[] = []
  const rootFeeds = (installation?.feedTopology?.rootFeeds ?? []).filter(
    (rootFeed) =>
      rootFeed.panelId === panel.id &&
      (rootFeed.busSectionId ?? getPrimaryPanelBusSectionId(panel)) === busSectionId
  )
  const hasGeneratedNormalHandoff = assemblies.some((assembly) =>
    assembly.loadHandoffs.some(
      (handoff) =>
        isGeneratedChangeoverNormalHandoff(assembly, handoff, panel, busSectionId) ||
        isGeneratedGridBypassMirrorHandoff(assembly, handoff, panel, busSectionId)
    )
  )
  const hasSectionHandoff = assemblies.some((assembly) =>
    assembly.loadHandoffs.some(
      (handoff) =>
        !isChangeoverNormalHandoffRecord(assembly, handoff) &&
        handoffTargetsSection(handoff, panel, busSectionId)
    )
  )
  const hasPanelInputCarrier =
    rootFeeds.length === 1 && hasSectionHandoff && isPanelInputCarrierRootFeed(rootFeeds[0]!)
  if (!(rootFeeds.length === 1 && (hasGeneratedNormalHandoff || hasPanelInputCarrier))) {
    for (const rootFeed of rootFeeds) {
      inputs.push({ kind: 'root-feed', rootFeed })
    }
  }
  for (const assembly of assemblies) {
    for (const handoff of assembly.loadHandoffs) {
      if (handoffTargetsSection(handoff, panel, busSectionId)) {
        inputs.push({ kind: 'supply-assembly-handoff', assembly, handoff })
      }
    }
  }
  return {
    panelId: panel.id,
    busSectionId,
    status: inputs.length === 0 ? 'unfed' : inputs.length === 1 ? 'single' : 'multiple',
    inputs,
  }
}
