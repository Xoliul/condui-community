import { syncDerivedEndpointFlags } from '@/lib/eendraad/endpointInsertAfter'
import { hideInlineConverterMetadataByDefault } from '@/lib/conversionLabels'
import { buildAutoSitplanPlacement } from '@/lib/plan/autoSitplanPlacement'
import { resolveSymbolPortsForWire, symbolSupportsWireDomain } from '@/lib/symbols'
import type { Circuit, ElectricalDomain, Endpoint } from '@/types/schema'
import type { ProjectV2 } from '@/types/projectV2'
import { generateId } from '@/utils/project'
import type { ElectricalImportCircuit, ElectricalImportEndpoint } from './types'
import type { ElectricalImportEndpointSymbol } from './endpointSymbols'

type Device = { type: string; symbol?: string | null }

/** The branches the compiler makes of a source circuit. */
export function expandImportBranches(
  circuit: ElectricalImportCircuit
): Array<{ endpoints: ElectricalImportEndpoint[] }> {
  const branches: Array<{ repeat?: number; endpoints: ElectricalImportEndpoint[] }> = circuit
    .branches?.length
    ? circuit.branches
    : (circuit.endpoints ?? []).map((endpoint) => ({ endpoints: [endpoint] }))
  return branches.flatMap((branch) =>
    Array.from({ length: branch.repeat ?? 1 }, () => branch)
  )
}

const isDcOnly = ({ symbol }: Device) => !!symbol && !symbolSupportsWireDomain(symbol, 'AC')

/** A battery or solar panel right behind a socket is a plug-in unit with its own AC side. */
const isPlugIn = ({ symbol }: Device, previous: Device | undefined) =>
  (symbol === 'solar_panel' || symbol === 'battery') && previous?.type === 'socket'

/**
 * Where a scan left DC devices wired to AC. A circuit of only such devices gets one inverter on
 * its trunk, as a drop on an empty circuit does; a trunk inverter would put other loads on DC, so
 * a mixed circuit gets one in front of the device on its own branch.
 */
function findMissingConverters(branches: readonly (readonly Device[])[]) {
  const devices = branches.flat()
  const trunk = devices.length > 0 && devices.every(isDcOnly)
  const before: Array<{ branch: number; index: number }> = []
  if (!trunk) {
    branches.forEach((branch, branchIndex) => {
      let domain: ElectricalDomain = 'AC'
      branch.forEach((device, index) => {
        if (domain === 'AC' && isDcOnly(device) && !isPlugIn(device, branch[index - 1])) {
          before.push({ branch: branchIndex, index })
          domain = 'DC'
        }
        if (!device.symbol) return
        const ports = resolveSymbolPortsForWire(device.symbol, domain)
        if (ports.matched && ports.oppositePortDomain) domain = ports.oppositePortDomain
      })
    })
  }
  return { trunk, before }
}

/** How many inverters the import will add to this source circuit. */
export function countMissingDcConverters(
  circuit: ElectricalImportCircuit,
  symbols: ReadonlyMap<ElectricalImportEndpoint, ElectricalImportEndpointSymbol['symbol']>
): number {
  const { trunk, before } = findMissingConverters(
    expandImportBranches(circuit).map((branch) =>
      (branch.endpoints ?? []).map((endpoint) => ({
        type: endpoint.type,
        symbol: symbols.get(endpoint) ?? endpoint.symbol,
      }))
    )
  )
  return trunk ? 1 : before.length
}

/** Run after plan targets are resolved: an added inverter shifts the positions in its branch. */
export function addMissingDcConverters(project: ProjectV2, circuit: Circuit): void {
  const byId = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const branches = (circuit.branches ?? []).map((branch) =>
    branch.endpointIds.map((id) => byId.get(id)!)
  )
  const { trunk, before } = findMissingConverters(branches)
  if (!trunk && !before.length) return

  // Left of the device it feeds, as a drop places it.
  const placementsBeside = (device: Endpoint) => {
    const anchor = device.placements[0]
    if (!anchor) return []
    const placement = buildAutoSitplanPlacement(project, {
      circuitId: circuit.id,
      floorId: anchor.floorId,
      placementId: generateId(),
      preferredPlanPos: { x: anchor.pos.x - 80, y: anchor.pos.y },
    })
    return placement ? [placement] : []
  }

  if (trunk) {
    circuit.trunkDevices = [
      ...(circuit.trunkDevices ?? []),
      {
        id: generateId(),
        type: 'conversion',
        symbol: 'inverter',
        label: '',
        trunkPosition: 0,
        conversionProps: {},
        placements: placementsBeside(branches[0]![0]!),
      },
    ]
    return
  }

  // Back to front, so earlier positions stay valid.
  for (const { branch, index } of [...before].reverse()) {
    const device = branches[branch]![index]!
    const inverter: Endpoint = {
      id: generateId(),
      type: 'fixed_appliance',
      symbol: 'inverter',
      label: circuit.branches![branch]!.label,
      placements: placementsBeside(device),
    }
    hideInlineConverterMetadataByDefault(inverter)
    circuit.endpoints.splice(circuit.endpoints.indexOf(device), 0, inverter)
    circuit.branches![branch]!.endpointIds.splice(index, 0, inverter.id)
  }
  syncDerivedEndpointFlags(circuit)
}
