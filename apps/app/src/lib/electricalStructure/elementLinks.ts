import { queryAllSupplyTrunkDevices } from '@/lib/feedTopology'
import type { ProjectV2 } from '@/types/projectV2'

/**
 * Electrical V2 elements are the plan-side copies of endpoints, boards, placements and wire
 * traces. One whose owner still exists is already in the structure; only a dangling one is a
 * record of its own.
 */

type Element = ProjectV2['elements'][number]

export interface ElectricalRecordIds {
  /** Projected endpoints and trunk devices. */
  deviceIds: ReadonlySet<string | undefined>
  panelIds: ReadonlySet<string | undefined>
  /** Projected placement occurrences. */
  placementIds: ReadonlySet<string | undefined>
}

/** A board's own plan symbol is stored as a device for the pseudo endpoint `panel_<panelId>`. */
export function isLinkedElectricalDevice(legacyEndpointId: string, ids: ElectricalRecordIds): boolean {
  return (
    ids.deviceIds.has(legacyEndpointId) ||
    (legacyEndpointId.startsWith('panel_') && ids.panelIds.has(legacyEndpointId.slice(6)))
  )
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

/** A board's own plan symbol; the TRiK import stores it as a fixed appliance with that symbol. */
function isBoardPlanCopy(element: Element): boolean {
  return (
    element.kind === 'electrical.panel_distribution' ||
    record(element.properties).symbol === 'panel_distribution'
  )
}

export function createElectricalElementLinkCheck(
  project: ProjectV2,
  ids: ElectricalRecordIds
): (element: Element) => boolean {
  const installation = project.disciplines.electrical?.installation
  // A wire trace can anchor on any supply device, also one only the compatibility list holds.
  const supplyDevices = queryAllSupplyTrunkDevices(project)
  const supplyDeviceIds = new Set(supplyDevices.map(({ id }) => id))
  const placementIds = new Set<unknown>([
    ...ids.placementIds,
    ...supplyDevices.flatMap((device) => (device.placements ?? []).map(({ id }) => id)),
    ...(installation?.junctionPanelPlacements ?? []).map(({ id }) => id),
    ...(installation?.earthingPlacements ?? []).map(({ id }) => id),
  ])
  const deviceElementIds = new Set(
    (project.disciplines.electrical?.devices ?? [])
      .filter((device) => isLinkedElectricalDevice(device.legacyEndpointId, ids))
      .flatMap((device) => device.elementIds)
  )
  const wireEndExists = (end: unknown) => {
    const { trunkDeviceId, endpointId } = record(end)
    const id = trunkDeviceId ?? endpointId
    return typeof id === 'string' && (supplyDeviceIds.has(id) || isLinkedElectricalDevice(id, ids))
  }
  return (element) => {
    const properties = record(element.properties)
    // A trace is only as good as both its ends.
    if (element.kind.startsWith('electrical.plan-wire.')) {
      const route = record(properties.route)
      return wireEndExists(route.from) && wireEndExists(route.to)
    }
    const placementId = record(properties.placement).id
    if (deviceElementIds.has(element.id) || placementIds.has(placementId)) return true
    const endpointIds = [
      ...(typeof properties.endpointId === 'string' ? [properties.endpointId] : []),
      ...(element.sourceRefs ?? [])
        .filter((ref) => ref.path?.includes('endpoints'))
        .map((ref) => ref.id),
    ]
    // The most specific link decides: a live board does not rescue a deleted endpoint.
    if (endpointIds.length) return endpointIds.some((id) => ids.deviceIds.has(id))
    if (placementId !== undefined) return false
    // Any other record naming a live board is not drawn by that board.
    return (
      isBoardPlanCopy(element) &&
      typeof properties.panelId === 'string' &&
      ids.panelIds.has(properties.panelId)
    )
  }
}
