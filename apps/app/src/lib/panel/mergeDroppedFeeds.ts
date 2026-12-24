import {
  editProjectSupplyAssemblies,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { selectProjectWireRuns } from '@/lib/projectV2/wireRuns'
import {
  getPanelInputDeviceStartIndex,
  isSupplyBranchDevice,
} from '@/lib/supplyAssembly/electricalTopology'
import {
  followProjectWireAnchorReferences,
  rekeyWireRunMember,
} from '@/lib/wires/wireAnchorMutation'
import type { ProjectV2 } from '@/types/projectV2'
import type { RootPanelFeedPath } from '@/types/schema'

/**
 * Moves the devices, cable settings and supply handoffs of a board's dropped feeds onto the feed
 * that stays. The incoming devices follow the ones already there, in series before the bus.
 */
export function mergeDroppedFeeds(
  project: ProjectWithOptionalV2Electrical,
  keep: RootPanelFeedPath,
  dropped: readonly RootPanelFeedPath[]
): void {
  const droppedIds = new Set(dropped.map((feed) => feed.id))
  for (const assembly of editProjectSupplyAssemblies(project)) {
    for (const { target } of assembly.loadHandoffs) {
      if (target.kind === 'root-feed' && droppedIds.has(target.rootFeedId)) target.rootFeedId = keep.id
    }
  }
  if (!dropped.some((feed) => feed.trunkDevices?.length)) return
  const chains = [keep, ...dropped].map((feed) => {
    const devices = [...(feed.trunkDevices ?? [])]
    const start = getPanelInputDeviceStartIndex(project, devices)
    const isInput = devices.map((device, index) => index >= start && !isSupplyBranchDevice(device))
    return {
      supply: devices.filter((_, index) => !isInput[index]),
      input: devices.filter((_, index) => isInput[index]),
    }
  })
  const input = chains.flatMap((chain) => chain.input)
  // Marked explicitly: layout and the supply graph split the feed at the first marked device.
  for (const device of input) device.supplyPanelInput = true
  keep.trunkDevices = [...chains.flatMap((chain) => chain.supply), ...input]
  keep.trunkDevices.forEach((device, index) => {
    device.trunkPosition = index
  })

  // Wire settings are stored per feed and named after the devices they connect.
  const replacements = new Map<string, string>()
  for (const feed of dropped) {
    if (feed.wireSections) keep.wireSections = { ...feed.wireSections, ...keep.wireSections }
    // An empty placeholder feed can share the id of the one that stays.
    if (feed.id === keep.id) continue
    const prefix = `feed:${feed.id}:`
    for (const run of selectProjectWireRuns(project)) {
      for (const from of run.members.filter((member) => member.startsWith(prefix))) {
        const to = `feed:${keep.id}:${from.slice(prefix.length)}`
        rekeyWireRunMember(run, from, to)
        replacements.set(from, to)
      }
    }
  }
  followProjectWireAnchorReferences(project as ProjectV2, replacements)
}
