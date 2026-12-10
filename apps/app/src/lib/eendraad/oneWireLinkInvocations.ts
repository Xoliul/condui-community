import type { CommandInvocation } from '@/lib/commands/project/types'
import { circuitContainsJunctionPanelIdentity, getJunctionIdentity, getNextJunctionIdentity, isSharedJunctionSymbol } from '@/lib/junctionIdentity'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { getTerminalStripPin, terminalStripOccurrenceId } from '@/lib/terminalStrip/labels'
import { isParallelContact } from '@/lib/eendraad/parallelSwitching'
import { getSupplyDevicesForDropTarget } from '@/lib/eendraad/dropWireDomain'
import { getDirectConverterChangeoverInsertIndex } from '@/lib/supplyAssembly/directConverterBackupUpgrade'
import type { ProjectV2 } from '@/types/projectV2'
import type { Circuit, Endpoint, TrunkDevice } from '@/types/schema'

/**
 * What a Link tool drag means, from its source and drop target, as the existing project commands
 * that carry it out. Design: apps/app/docs/context/future/onewire-parallel-switching.md, "One link
 * tool, four meanings". The callers dry-run the invocations, so the commands' own checks decide.
 */
export type OneWireLinkMeaning = 'parallel' | 'identity' | 'changeover'

export type OneWireLinkPlan =
  | { ok: true; meaning: OneWireLinkMeaning; invocations: CommandInvocation[] }
  | { ok: false; code: string }

interface Located {
  entity: Endpoint | TrunkDevice
  kind: 'endpoint' | 'trunkDevice'
  circuit?: Circuit
}

/** Endpoints and the circuits' own devices (trunk and row devices), each with its circuit. */
export function locateLinkEntity(project: ProjectV2, id: string): Located | undefined {
  for (const circuit of [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)) {
    const endpoint = circuit.endpoints.find((candidate) => candidate.id === id)
    if (endpoint) return { entity: endpoint, kind: 'endpoint', circuit }
    const device = [...(circuit.trunkDevices ?? []), ...(circuit.branches ?? []).flatMap((branch) => branch.branchDevices ?? [])]
      .find((candidate) => candidate.id === id)
    if (device) return { entity: device, kind: 'trunkDevice', circuit }
  }
  return undefined
}

function identityInvocations(source: Located, identity: string): CommandInvocation[] {
  const { entity } = source
  if (entity.symbol === 'terminal_strip') {
    const pin = getTerminalStripPin(entity) ?? 1
    return [{ id: 'properties.edit', input: { actions: [{ kind: 'terminalStripPin', occurrenceId: terminalStripOccurrenceId(entity.id, 'incoming'), stripId: identity, pin }] } }]
  }
  if (entity.symbol === 'junction_panel' && source.kind === 'trunkDevice')
    return [{ id: 'properties.edit', input: { actions: [{ kind: 'junctionPanelIdentity', deviceId: entity.id, identity }] } }]
  return [{ id: 'properties.edit', input: { edits: [{ kind: source.kind, ids: [entity.id], set: { junctionIdentity: identity } }] } }]
}

/** Link-tool id of a board's supply symbol: the drop target for a second source. */
export function supplyLinkId(panelId: string): string {
  return `supply:${panelId}`
}

const panelOfSupplyLinkId = (id: string) => (id.startsWith('supply:') ? id.slice('supply:'.length) : undefined)

/** The board's own supply devices, in feed order (shared with the supply drop behaviours). */
function supplyDevicesOf(project: ProjectV2, panelId: string): TrunkDevice[] {
  return getSupplyDevicesForDropTarget({ type: 'supplyWire', panelId, supplyFeedScope: 'root' }, project)
}

/** A board fed straight from an inverter whose supply has no changeover yet: the inverter, or undefined. */
export function findSecondSourceOfPanel(project: ProjectV2, panelId: string): TrunkDevice | undefined {
  const devices = supplyDevicesOf(project, panelId)
  if (devices.some((device) => device.symbol === 'source_changeover')) return undefined
  return devices.find((device) => device.supplyPath === 'converter-branch')
}

/**
 * A second source onto the supply: the board's grid and its inverter then both feed through a
 * modular changeover (grid on port 1, inverter on port 2). This is the existing changeover drop
 * (`sourceChangeoverBehavior`), with its slot taken from data instead of a hit zone.
 */
function planChangeover(project: ProjectV2, sourceId: string, panelId: string): OneWireLinkPlan {
  const devices = supplyDevicesOf(project, panelId)
  if (devices.some((device) => device.symbol === 'source_changeover')) return { ok: false, code: 'already_changeover' }
  const converter = devices.find((device) => device.id === sourceId)
  if (!converter || converter.supplyPath !== 'converter-branch') return { ok: false, code: 'not_this_supply' }
  // The one slot the changeover drop accepts: after the inverter's AC output devices.
  const slot = getDirectConverterChangeoverInsertIndex(devices)
  if (slot === null) return { ok: false, code: 'not_this_supply' }
  return {
    ok: true,
    meaning: 'changeover',
    invocations: [{ id: 'electrical.placeSymbol', input: { symbolId: 'source_changeover', target: {
      type: 'supplyWire', panelId, supplyFeedScope: 'root', supplyDeviceInsertIndex: slot, supplyConverterChangeoverSlot: true,
    } } }],
  }
}

/** What an identity link gives its two sides. */
export interface IdentityLinkPreview {
  /** The source's own name; empty when it has none. */
  sourceIdentity: string
  /** The target's own name; empty when it has none. */
  targetIdentity: string
  /** The one name both get. */
  resultIdentity: string
}

/**
 * The identities of an identity link. The target's name wins. An unnamed target takes the source's
 * name, so a named box is never split from its other occurrences; with neither named, both get the
 * next free name. The plan and the canvas preview both read this, so they cannot disagree.
 */
export function resolveIdentityLink(project: ProjectV2, source: Endpoint | TrunkDevice, target: Endpoint | TrunkDevice): IdentityLinkPreview {
  const sourceIdentity = getJunctionIdentity(source)
  const targetIdentity = getJunctionIdentity(target)
  return { sourceIdentity, targetIdentity, resultIdentity: targetIdentity || sourceIdentity || getNextJunctionIdentity(project, target.symbol!) }
}

/** An unnamed occurrence shows a dash, never a made-up name. */
const UNNAMED = '—'

/** The identity to show next to a junction box, panel or strip: its own name, or a dash when it has none. */
export function identityLabel(identity: string): string {
  return identity || UNNAMED
}

/** What a hover on a target says: the side that changes its name, an arrow, and the name both get. */
export function formatIdentityLinkPreview(preview: IdentityLinkPreview): string {
  const sourceRenamed = preview.resultIdentity.toUpperCase() !== preview.sourceIdentity.toUpperCase()
  return `${identityLabel(sourceRenamed ? preview.sourceIdentity : preview.targetIdentity)} → ${preview.resultIdentity}`
}

/** Linking one junction box, panel or strip onto another of its kind, or undefined for any other pair. */
export function previewIdentityLink(project: ProjectV2, sourceId: string, targetId: string): IdentityLinkPreview | undefined {
  const source = locateLinkEntity(project, sourceId)
  const target = locateLinkEntity(project, targetId)
  if (!source || !target || sourceId === targetId) return undefined
  if (!isSharedJunctionSymbol(source.entity.symbol) || target.entity.symbol !== source.entity.symbol) return undefined
  return resolveIdentityLink(project, source.entity, target.entity)
}

export function planOneWireLink(project: ProjectV2, sourceId: string, targetId: string): OneWireLinkPlan {
  const supplyPanelId = panelOfSupplyLinkId(targetId)
  if (supplyPanelId) return planChangeover(project, sourceId, supplyPanelId)
  const source = locateLinkEntity(project, sourceId)
  const target = locateLinkEntity(project, targetId)
  if (!source || !target || sourceId === targetId) return { ok: false, code: 'endpoint_not_found' }

  if (isSharedJunctionSymbol(source.entity.symbol)) {
    if (target.entity.symbol !== source.entity.symbol) return { ok: false, code: 'different_junction_kind' }
    const { sourceIdentity, targetIdentity, resultIdentity: identity } = resolveIdentityLink(project, source.entity, target.entity)
    if (targetIdentity && targetIdentity.toUpperCase() === sourceIdentity.toUpperCase())
      return { ok: false, code: 'already_same_identity' }
    const renamesSource = identity.toUpperCase() !== sourceIdentity.toUpperCase()
    const panelCircuit = source.entity.symbol === 'junction_panel' ? (renamesSource ? source : target).circuit : undefined
    const renamed = renamesSource ? source.entity.id : target.entity.id
    if (panelCircuit && circuitContainsJunctionPanelIdentity(panelCircuit, identity, renamed))
      return { ok: false, code: 'junction_panel_in_circuit' }
    return {
      ok: true,
      meaning: 'identity',
      invocations: [
        ...(targetIdentity ? [] : identityInvocations(target, identity)),
        ...(renamesSource ? identityInvocations(source, identity) : []),
      ],
    }
  }

  if (source.kind === 'endpoint' && target.kind === 'endpoint' && isParallelContact(source.entity as Endpoint))
    return { ok: true, meaning: 'parallel', invocations: [{ id: 'electrical.linkParallel', input: { sourceEndpointId: sourceId, targetEndpointId: targetId } }] }
  return { ok: false, code: 'not_linkable' }
}
