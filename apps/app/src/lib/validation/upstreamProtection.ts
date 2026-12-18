import type { Circuit, ProtectionDevice, TrunkDevice } from '@/types/schema'
import type { CheckContext } from './core/types'
import { getPanelBusSectionFeedProjection } from '@/lib/feedTopology'
import { getPrimaryPanelBusSectionId } from '@/lib/panel/panelBusSections'
import { resolvePanelSupplyLinkForPanelInPanels } from '@/lib/eendraad/panelSupplyLink'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
} from '@/lib/projectV2/electrical'
import { isPanelPlacementCarrierCircuit } from './core/primitives/common'
import { getCircuitBranches } from '@/lib/layout/endpointChains'
import { isDomoticaPanelFeedEndpoint } from '@/lib/eendraad/panelSupplyLink'
import { findVirtualPanelOwner, isVirtualPanel } from '@/lib/supplyTaps/virtualPanel'
import { findSupplyTapAnchorOfCircuit } from '@/lib/supplyTaps/upstreamTrunkDevices'
import { getSupplyTapUpstreamDevicesForOwner } from '@/lib/supplyTaps/tapFeedDevice'
import { isStructuralCarrierProtection } from '@/lib/eendraad/structuralCarrier'
import { fedChildrenOf, feedParentOf, hasFedProtections } from '@/lib/eendraad/fedChildCircuit'
import type { Endpoint } from '@/types/schema'

/**
 * Index of the branch a module feeds in its circuit: climbs from a (possibly nested) module to the
 * root module of the circuit and returns the position of the branch that holds it. A trunk device
 * below that branch does not protect what the module feeds.
 */
function moduleBranchIndex(feederCircuit: Circuit, start: Endpoint | undefined): number {
  let source = start
  const ancestry = new Set<string>()
  while (source?.domoticaChildProps && !ancestry.has(source.id)) {
    ancestry.add(source.id)
    const parentId: string = source.domoticaChildProps.parentEndpointId
    source = feederCircuit.endpoints.find((endpoint) => endpoint.id === parentId)
  }
  return Math.max(0, getCircuitBranches(feederCircuit)
    .findIndex((branch) => branch.some((endpoint) => endpoint.id === source?.id)))
}

export type UpstreamProtection = {
  id: string
  type: ProtectionDevice['type']
  residualCurrentType?: ProtectionDevice['residualCurrentType']
  sensitivityMa?: number
  ratingA?: number
  // Present at runtime because entries spread the real device; read by the selectivity check.
  label?: string
  curve?: ProtectionDevice['curve']
  tripSettings?: ProtectionDevice['tripSettings']
  fuseClass?: ProtectionDevice['fuseClass']
  offenderKind: 'protection' | 'device'
  supply?: boolean
}

/** One topology index per validation run, including container circuits and board feeders. */
const indexes = new WeakMap<object, Map<string, UpstreamProtection[]>>()
const finalCircuitIndexes = new WeakMap<object, Map<string, Circuit[]>>()
type GroupingQualification = 'downstream' | 'origin' | 'unknown'
const groupingQualifications = new WeakMap<object, Map<string, GroupingQualification>>()

export function circuitUpstreamProtections(
  context: CheckContext,
  circuitId: string
): UpstreamProtection[] {
  let index = indexes.get(context.query)
  if (!index) {
    const { query, project } = context
    const panels = getProjectElectricalPanels(project)
    const installation = getProjectElectricalInstallation(project)
    const circuits = new Map(query.getCircuits().map((circuit) => [circuit.id, circuit]))
    const parents = new Map<string, string[]>()
    const directProtections = new Map<string, ProtectionDevice[]>()
    const owner = new Map<string, ReturnType<typeof query.getPanelById>>()
    for (const panel of query.getBoards()) {
      for (const circuit of query.getCircuits(panel.id)) owner.set(circuit.id, panel)
      for (const protection of panel.protections) {
        for (const circuit of protection.circuits ?? []) {
          directProtections.set(circuit.id, [
            ...(directProtections.get(circuit.id) ?? []),
            protection,
          ])
        }
      }
    }
    for (const circuit of circuits.values()) {
      for (const child of circuit.subCircuitIds ?? []) {
        parents.set(child, [...(parents.get(child) ?? []), circuit.id])
      }
    }
    index = new Map()
    const hasFed = hasFedProtections(panels)
    for (const circuit of circuits.values()) {
      const devices = new Map<string, UpstreamProtection>()
      const visited = new Set<string>()
      const addTrunk = (device: TrunkDevice, supply = false) => {
        if (device.type !== 'protection' || !device.protectionType) return
        devices.set(device.id, {
          ...device,
          type: device.protectionType,
          offenderKind: 'device',
          supply,
        })
      }
      const visit = (id: string, isContainer = false, lastUpstreamBranch = 0) => {
        if (visited.has(id)) return
        visited.add(id)
        const current = circuits.get(id)
        if (!current) return
        // A device below an earlier branch does not protect that entire final
        // circuit. Container child circuits leave after the parent trunk.
        // Stored order breaks same-position ties in the upstream-to-downstream
        // drawing. Reverse that entire order, including ties, for ancestry.
        for (const device of [...(current.trunkDevices ?? [])].sort(
          (a, b) => a.trunkPosition - b.trunkPosition
        ).reverse()) {
          if (isContainer || device.trunkPosition <= lastUpstreamBranch) addTrunk(device)
        }
        for (const device of directProtections.get(id) ?? []) {
          if (!isStructuralCarrierProtection(device)) {
            devices.set(device.id, { ...device, offenderKind: 'protection' })
          }
        }
        const parentIds = parents.get(id) ?? []
        for (const parent of parentIds) visit(parent, true)
        if (parentIds.length > 0) return
        // A circuit fed from a module output hangs under the parent circuit, not on the board's bus:
        // its head (and the RCD above it) came through directProtections; continue up the parent.
        const fed = hasFed ? feedParentOf(panels, id) : null
        if (fed) {
          visit(fed.parentCircuit.id, false, moduleBranchIndex(fed.parentCircuit, fed.moduleEndpoint))
          return
        }
        const panel = owner.get(id)
        if (!panel) return
        if (isVirtualPanel(panel)) {
          // Supply taps leave the owner's grid-side supply wire: the owner's trunk devices from
          // the grid source up to the anchor protect them. Nothing downstream of the anchor does.
          const tapOwner = findVirtualPanelOwner(panels, panel.id)
          const anchor = findSupplyTapAnchorOfCircuit(panel, id)
          if (!tapOwner || !anchor || !installation) return
          const upstream = getSupplyTapUpstreamDevicesForOwner(installation, tapOwner, anchor)
          for (const device of [...upstream].reverse()) addTrunk(device, true)
          return
        }
        if (panel.isMain && installation) {
          const protection = query.getProtectionForCircuit(id)
          const section =
            protection?.busSectionId ?? current.busSectionId ?? getPrimaryPanelBusSectionId(panel)
          const projection = getPanelBusSectionFeedProjection(installation, panels, panel, section)
          for (const device of [...(projection?.devices ?? [])].reverse()) addTrunk(device, true)
        } else {
          const link = resolvePanelSupplyLinkForPanelInPanels(panels, panel.id)
          if (link?.feederCircuit) {
            const source = link.sourcePanelEndpoint
            const branchIndex = isDomoticaPanelFeedEndpoint(source)
              ? moduleBranchIndex(link.feederCircuit, source)
              : 0
            visit(link.feederCircuit.id, false, branchIndex)
          }
        }
      }
      visit(circuit.id)
      index.set(circuit.id, [...devices.values()])
    }
    indexes.set(context.query, index)
  }
  return index.get(circuitId) ?? []
}

/**
 * A circuit that only carries bare modules whose outputs are all fed circuits has no load of its own:
 * its fed children are the final circuits, so it is not counted a second time.
 */
function isBareFedParent(panels: ReturnType<typeof getProjectElectricalPanels>, circuit: Circuit): boolean {
  if (!hasFedProtections(panels)) return false
  if (!circuit.endpoints.every((endpoint) => endpoint.symbol === 'domotica')) return false
  return fedChildrenOf(panels, circuit).length > 0
}

export function downstreamFinalCircuits(context: CheckContext, deviceId: string): Circuit[] {
  let index = finalCircuitIndexes.get(context.query)
  if (!index) {
    index = new Map()
    const qualifications = new Map<string, GroupingQualification>()
    const circuits = new Map(context.query.getCircuits().map((circuit) => [circuit.id, circuit]))
    const panels = getProjectElectricalPanels(context.project)
    for (const circuit of circuits.values()) {
      if (
        circuit.subCircuitIds?.length ||
        circuit.endpoints.length === 0 ||
        isPanelPlacementCarrierCircuit(context.query, circuit.id) ||
        context.query.getCircuitKind(circuit.id) === 'subpanel' ||
        isBareFedParent(panels, circuit)
      )
        continue
      const path = circuitUpstreamProtections(context, circuit.id)
      for (const device of path) {
        const existing = index.get(device.id)
        if (existing) existing.push(circuit)
        else index.set(device.id, [circuit])
      }
      // Walk from origin toward the final circuit once. Every grouping lookup
      // then reuses this result rather than rescanning every path for every RCD.
      let hasRcdAbove = false
      let hasConfirmedMainAbove = false
      for (let position = path.length - 1; position >= 0; position -= 1) {
        const device = path[position]!
        if (device.type !== 'RCD' && device.type !== 'RCBO') continue
        const qualification: GroupingQualification = hasConfirmedMainAbove
          ? 'downstream'
          : !hasRcdAbove && device.supply
            ? 'origin'
            : 'unknown'
        const previous = qualifications.get(device.id)
        qualifications.set(
          device.id,
          previous === 'downstream' || qualification === 'downstream'
            ? 'downstream'
            : previous === 'unknown'
              ? 'unknown'
              : qualification
        )
        hasRcdAbove = true
        if (
          device.sensitivityMa != null &&
          device.sensitivityMa > 0 &&
          device.sensitivityMa <= 300
        ) {
          hasConfirmedMainAbove = true
        }
      }
    }
    finalCircuitIndexes.set(context.query, index)
    groupingQualifications.set(context.query, qualifications)
  }
  return index.get(deviceId) ?? []
}

/** FOD AREI FAQ pp. 7, 13: the eight-circuit limit is for the downstream RCD,
 * not the origin RCD itself, even if that origin device is rated 30 mA. */
export function rcdGroupingQualification(
  context: CheckContext,
  deviceId: string
): GroupingQualification {
  downstreamFinalCircuits(context, deviceId)
  return groupingQualifications.get(context.query)?.get(deviceId) ?? 'unknown'
}
