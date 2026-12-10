/**
 * A clamp (current-transformer) energy meter measures through a coil around a conductor, so no
 * power passes through it: it ends its circuit trunk or branch. `energyMeterProps.connection`
 * absent means a direct meter, which passes power through.
 */
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import type { Circuit, Endpoint, Panel, TrunkDevice } from '@/types/schema'
import type { ProjectV2 } from '@/types/projectV2'
import { getProjectElectricalInstallation, getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { groupEndpointsIntoBranches } from '@/lib/layout/endpointChains'

export type MeterConnection = 'direct' | 'clamp'

type MeterLike = Pick<Endpoint | TrunkDevice, 'symbol' | 'energyMeterProps'>

export function isClampMeter(meter: MeterLike | null | undefined): boolean {
  return meter?.symbol === 'energy_meter' && meter.energyMeterProps?.connection === 'clamp'
}

/** The clamp meter on a circuit's own trunk, if any. */
export function getTrunkClampMeter(circuit: Pick<Circuit, 'trunkDevices'> | null | undefined): TrunkDevice | undefined {
  return circuit?.trunkDevices?.find(isClampMeter)
}

/** Whether anything is drawn or fed after this meter on its trunk. */
function trunkHasDownstream(circuit: Circuit, meterId: string, feedsPanel: boolean): boolean {
  const devices = [...(circuit.trunkDevices ?? [])].sort((a, b) => (a.trunkPosition ?? 0) - (b.trunkPosition ?? 0))
  const index = devices.findIndex((device) => device.id === meterId)
  if (index < devices.length - 1 || feedsPanel || circuit.subCircuitIds?.length) return true
  const branches = circuit.branches ?? []
  // Rows below the meter's trunk position hang off the cable before it; risers have no such order.
  const rowsBefore = branches.some((branch) => (branch.stem ?? 0) > 0) ? 0 : devices[index]!.trunkPosition ?? 0
  const before = new Set(branches.filter((branch) => isOneWireRootRow(branch)).slice(0, rowsBefore).flatMap((branch) => branch.endpointIds))
  return circuit.endpoints.some((endpoint) => !before.has(endpoint.id))
}

/** Whether a branch continues or forks after this meter. */
function endpointHasDownstream(circuit: Circuit, meterId: string): boolean {
  // A circuit that stores no branches is drawn in the chains grouped from its endpoint order.
  const chains = circuit.branches?.length
    ? circuit.branches.map((branch) => branch.endpointIds)
    : groupEndpointsIntoBranches(circuit.endpoints).map((chain) => chain.map((endpoint) => endpoint.id))
  return (circuit.branches ?? []).some((branch) => branch.forkFrom?.afterEndpointId === meterId) ||
    chains.some((ids) => ids.includes(meterId) && ids[ids.length - 1] !== meterId)
}

interface MeterSite {
  meter: Endpoint | TrunkDevice
  /** `unsupported`: a position where a clamp meter cannot be chosen yet (supply, earthing, DC, feeders). */
  state: 'available' | 'downstream' | 'unsupported'
}

function collectMeterSites(panels: Panel[], supplyDevices: TrunkDevice[]): MeterSite[] {
  const sites: MeterSite[] = supplyDevices
    .filter((device) => device.symbol === 'energy_meter')
    .map((meter) => ({ meter, state: 'unsupported' }))
  for (const panel of walkPanels(panels)) {
    for (const circuit of panel.circuits ?? []) {
      if (circuit.code !== 'PANEL') continue
      for (const meter of circuit.trunkDevices ?? []) {
        if (meter.symbol === 'energy_meter') sites.push({ meter, state: 'unsupported' })
      }
    }
    for (const circuit of collectCircuits(panel)) {
      const owner = panel.protections?.find((protection) => protection.circuits?.some((entry) => entry.id === circuit.id))
      for (const meter of circuit.trunkDevices ?? []) {
        if (meter.symbol !== 'energy_meter') continue
        const unsupported = !!(owner?.directTrunkFeeder || circuit.supplySource || circuit.dcBusSource ||
          meter.supplyPath || meter.converterDcConnection)
        sites.push({
          meter,
          state: unsupported ? 'unsupported'
            : trunkHasDownstream(circuit, meter.id, !!owner?.subPanelId) ? 'downstream' : 'available',
        })
      }
      for (const meter of circuit.endpoints) {
        if (meter.symbol !== 'energy_meter') continue
        sites.push({ meter, state: endpointHasDownstream(circuit, meter.id) ? 'downstream' : 'available' })
      }
    }
  }
  return sites
}

function projectMeterSites(project: ProjectV2): MeterSite[] {
  const installation = getProjectElectricalInstallation(project)
  return collectMeterSites(getProjectElectricalPanels(project), [
    ...(installation?.mainSupply?.supplyTrunkDevices ?? []),
    ...(installation?.groundTrunkDevices ?? []),
  ])
}

/** Whether the meter with this id may be a clamp meter where it is now. */
export function getClampMeterAvailability(
  panels: Panel[],
  meterId: string
): MeterSite['state'] {
  return collectMeterSites(panels, []).find((site) => site.meter.id === meterId)?.state ?? 'unsupported'
}

/** Clamp meters standing where they cannot: with something after them, or somewhere unsupported. */
export function getMisplacedClampMeterIds(project: ProjectV2): string[] {
  return projectMeterSites(project)
    .filter((site) => isClampMeter(site.meter) && site.state !== 'available')
    .map((site) => site.meter.id)
}
