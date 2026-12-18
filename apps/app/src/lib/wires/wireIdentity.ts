import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import { buildWireBusIndex } from './wireBusIndex'
import { circuitIdFromWireAnchor, resolveConductorMarks } from './conductorMarks'
import { stampConductorColours } from './conductorColourStamp'
import { isWireLabelVisibleForSegment } from '@/lib/wireLabelVisibility'
import { wireRunAppearance } from './wireRunAppearance'
import { getTrunkDevicePath } from '@/lib/eendraad/trunkDeviceStems'
import { circuitHasRootStems, getBranchStem, getEmptyRiserWireAnchor } from './riserStems'
import { applyWireInstallationSpecification, circuitWireSpecifications } from './circuitWireSpecifications'
import { asRailCable, isRailFeederAnchor, railRunByGroup, secondaryBusFeederCircuitId } from './railWireRuns'
import {
  isProjectDefaultCableAnchor,
  resolveDerivedCircuitCable,
  SEEDED_AC_CIRCUIT_CABLE_KIND,
  withProjectDefaultCableKind,
} from './circuitWireDefaults'
import type { CableSpec, Circuit, Installation, Panel, WireSegment } from '@/types/schema'
import type { WireRun } from '@/types/projectV2'
import type { OffGridSupplyAssembly } from '@/types/supplyAssembly'
import {
  deriveWireAnchorKey,
  findWireRunForAnchor,
  fromWireRunRoute,
} from '@/lib/projectV2/wireRuns'

function splitBusFeedAnchor(
  segment: WireSegment,
  installation: Installation | undefined,
  assemblies: readonly OffGridSupplyAssembly[]
): string | undefined {
  if (!segment.busSectionId || !segment.panelId ||
    (!segment.id.startsWith('bus-feed-protection-wire-') &&
      !segment.id.startsWith('bus-feed-stub-'))) return undefined
  const deviceId = segment.toElementId ?? segment.fromElementId
  if (!deviceId) return undefined
  const matchingFeeds = (installation?.feedTopology?.rootFeeds ?? []).filter((feed) =>
    feed.panelId === segment.panelId && feed.busSectionId === segment.busSectionId &&
    feed.trunkDevices?.some((device) => device.id === deviceId))
  if (matchingFeeds.length !== 1) return undefined
  const feed = matchingFeeds[0]!
  const handoffs = assemblies.flatMap((assembly) => assembly.loadHandoffs.flatMap((handoff) =>
    handoff.target.kind === 'panel-bus-input' &&
    handoff.target.panelId === segment.panelId &&
    handoff.target.busSectionId === segment.busSectionId
      ? [{ assembly, handoff }] : []))
  if (handoffs.length > 1) return undefined
  const owner = handoffs[0]
  const changeover = owner?.assembly.nodes.find((node) => node.kind === 'changeover-switch')
  const changeoverLoad = !!changeover && !!owner && owner.assembly.connections.some((connection) =>
    connection.domain === 'AC' && connection.pathRole === 'load-ac' &&
    connection.endpoints[1].nodeId === owner.handoff.handoffNodeId)
  const changeoverPanelFeed = changeoverLoad && !!changeover?.deviceId
  const feedRun = (role: string, ends: string[]) => deriveWireAnchorKey({
    kind: 'feed-run', feedPathId: feed.id,
    runKey: `supply:${segment.panelId}:${role}:${ends.sort().join('<>')}`,
  })
  // The upper piece is the physical device→bus connection. The lower piece
  // is its source→device connection, even though the drawing runs downward.
  if (segment.id.startsWith('bus-feed-stub-')) {
    if (changeoverLoad) return feedRun('changeover-load', [
      `changeover:${changeover!.deviceId ?? changeover!.id}:load`, `device:${deviceId}`,
    ])
    const incoming = owner?.assembly.connections.filter((connection) =>
      connection.endpoints.some((endpoint) => endpoint.nodeId === owner.handoff.handoffNodeId)) ?? []
    return incoming.length === 1
      ? deriveWireAnchorKey({ kind: 'supply-connection',
          assemblyId: owner!.assembly.id, connectionId: incoming[0]!.id })
      : undefined
  }
  if (segment.fromElementId && segment.toElementId) return feedRun(
    changeoverPanelFeed ? 'changeover-load' : 'serial',
    [`device:${segment.fromElementId}`, `device:${segment.toElementId}`]
  )
  return feedRun(changeoverPanelFeed ? 'changeover-load' : 'serial', [
    `device:${deviceId}`,
    changeoverPanelFeed ? `backup-bus:${segment.busSectionId}` : `panel-bus:${segment.panelId}`,
  ])
}

function assemblyHandoffWireAnchor(
  segment: WireSegment,
  installation: Installation | undefined
): string | undefined {
  if (!segment.busSectionId ||
    !segment.supplySectionKey?.includes(':changeover-load:')) return undefined
  const feeds = installation?.feedTopology?.rootFeeds.filter((feed) =>
    feed.panelId === segment.panelId && feed.busSectionId === segment.busSectionId) ?? []
  if (feeds.length !== 1) return undefined
  const receiving = [...(feeds[0]!.trunkDevices ?? [])]
    .filter((device) => device.supplyPanelInput)
    .sort((left, right) => left.trunkPosition - right.trunkPosition)[0]
  const changeoverId = segment.supplySectionKey.match(/<>changeover:([^:]+):load$/)?.[1]
  if (!receiving || !changeoverId) return undefined
  return deriveWireAnchorKey({ kind: 'feed-run', feedPathId: feeds[0]!.id,
    runKey: `supply:${segment.panelId}:changeover-load:${[
      `changeover:${changeoverId}:load`, `device:${receiving.id}`,
    ].sort().join('<>')}` })
}

function sharedGridWireAnchor(
  segment: WireSegment,
  panels: readonly Panel[],
  installation: Installation | undefined
): string | undefined {
  const section = segment.supplySectionKey?.split(':changeover-shared-grid:')[1]
  if (!section || !installation?.feedTopology) return undefined
  const feeds = installation.feedTopology.rootFeeds.filter((feed) => feed.panelId === segment.panelId)
  if (feeds.length !== installation.feedTopology.rootFeeds.length) return undefined
  const primarySectionId = panels.find((panel) => panel.id === segment.panelId)?.primaryBusSectionId
  const feed = feeds.find((candidate) => candidate.busSectionId === primarySectionId) ?? feeds[0]
  if (!feed) return undefined
  const endpoints = section.split('<>')
  if (endpoints.length !== 2 || !endpoints.every((token) =>
    token.startsWith('device:') || token.startsWith('utility:'))) return undefined
  const tokens = endpoints.map((token) => token.startsWith('utility:')
    ? `utility:${segment.panelId}` : token).sort()
  return deriveWireAnchorKey({ kind: 'feed-run', feedPathId: feed.id,
    runKey: `supply:${segment.panelId}:serial:${tokens.join('<>')}` })
}

/** Resolve electrical identity, never geometry or a generated segment id. */
export function stampWireSegmentAnchors(
  segments: WireSegment[],
  panels: Panel[],
  installation?: Installation,
  supplyAssemblies: readonly OffGridSupplyAssembly[] = []
): void {
  const buses = buildWireBusIndex(panels)
  const trunks = new Set<string>()
  const circuits = new Map<string, Circuit>()
  const visit = (panel: Panel) => {
    for (const circuit of [
      ...(panel.circuits ?? []),
      ...panel.protections.flatMap((p) => p.circuits ?? []),
    ]) {
      circuits.set(circuit.id, circuit)
      for (const device of [
        ...(circuit.trunkDevices ?? []),
        ...(circuit.branches ?? []).flatMap((b) => b.branchDevices ?? []),
      ]) {
        trunks.add(`${circuit.id}:${device.id}`)
      }
    }
    panel.subPanels?.forEach(visit)
  }
  panels.forEach(visit)
  for (const segment of segments) {
    segment.wireAnchor ??= splitBusFeedAnchor(segment, installation, supplyAssemblies)
    segment.wireAnchor ??= assemblyHandoffWireAnchor(segment, installation)
    segment.wireAnchor ??= sharedGridWireAnchor(segment, panels, installation)
    const busGroup =
      segment.type === 'mainBus' && segment.busSectionId
        ? `panel-bus:${segment.panelId}:${segment.busSectionId}`
        : segment.type === 'mainBus' && segment.circuitId
          ? `circuit-bus:${segment.circuitId}`
          : (segment.type === 'trunk' || segment.toElementType === 'secondaryBus') &&
              segment.fromElementType === 'rcd' &&
              segment.fromElementId
            ? `protection-bus:${segment.fromElementId}`
            : undefined
    if (busGroup) {
      const defaultCable = buses.cableByGroup.get(busGroup)
      if (defaultCable) segment.cable = defaultCable
      segment.wireBusGroup = busGroup
      segment.wireAnchors = buses.membersByGroup.get(busGroup) ?? []
      continue
    }
    const tapGroup = segment.toElementId
      ? buses.groupByProtection.get(segment.toElementId)
      : undefined
    if (tapGroup && !segment.isSubPanelSupply) {
      const defaultCable = buses.cableByGroup.get(tapGroup)
      const override = segment.circuitId
        ? circuits
            .get(segment.circuitId)
            ?.sectionWireOverrides?.find(
              (candidate) =>
                candidate.toElementId === segment.toElementId &&
                candidate.toElementType === segment.toElementType &&
                (candidate.domain ?? 'AC') === (segment.domain ?? 'AC')
            )
        : undefined
      if (defaultCable && !override?.cable) segment.cable = defaultCable
    }
    if (segment.wireAnchor) {
      segment.wireAnchors = [segment.wireAnchor]
      continue
    }
    if (segment.supplyAssemblyId && segment.supplyConnectionId) {
      segment.wireAnchor = deriveWireAnchorKey({
        kind: 'supply-connection',
        assemblyId: segment.supplyAssemblyId,
        connectionId: segment.supplyConnectionId,
      })
    } else if (
      !segment.circuitId &&
      segment.fromElementType !== 'ground' &&
      segment.type !== 'mainBus' &&
      (segment.isSupplyTrunk || segment.supplyWireRole) &&
      !segment.supplySectionKey
    ) {
      const feed = installation?.feedTopology?.rootFeeds.find((f) => f.panelId === segment.panelId)
      if (feed) {
        const ends = [`panel-bus:${segment.panelId}`, `utility:${segment.panelId}`].sort()
        segment.wireAnchor = deriveWireAnchorKey({
          kind: 'feed-run',
          feedPathId: feed.id,
          runKey: `supply:${segment.panelId}:serial:${ends.join('<>')}`,
        })
      }
    } else if (segment.supplySectionKey) {
      const feed = installation?.feedTopology?.rootFeeds.find((f) => f.panelId === segment.panelId)
      if (feed)
        segment.wireAnchor = deriveWireAnchorKey({
          kind: 'feed-run',
          feedPathId: feed.id,
          runKey: segment.supplySectionKey,
        })
    } else if (segment.circuitId && segment.toElementId &&
      trunks.has(`${segment.circuitId}:${segment.toElementId}`)) {
      segment.wireAnchor = deriveWireAnchorKey({
        kind: 'circuit-section',
        circuitId: segment.circuitId,
        nodeRef: `trunk-device:${segment.toElementId}`,
        domain: segment.domain,
      })
    } else if (segment.circuitId && segment.converterDcConnection && !segment.toElementId) {
      const { converterId, connectionIndex } = segment.converterDcConnection
      segment.wireAnchor = deriveWireAnchorKey({
        kind: 'circuit-section',
        circuitId: segment.circuitId,
        nodeRef: `open-end:converter:${converterId}:dc-${connectionIndex}`,
        domain: 'DC',
      })
    } else if (
      segment.toElementId &&
      (segment.toElementType === 'protection' || segment.toElementType === 'rcd')
    ) {
      segment.wireAnchor = deriveWireAnchorKey({
        kind: 'protection-input',
        panelId: segment.panelId,
        protectionId: segment.toElementId,
        domain: segment.domain,
      })
    } else if (segment.circuitId && segment.toElementId && segment.toElementType === 'endpoint') {
      const kind = trunks.has(`${segment.circuitId}:${segment.toElementId}`)
        ? 'trunk-device'
        : 'endpoint'
      segment.wireAnchor = deriveWireAnchorKey({
        kind: 'circuit-section',
        circuitId: segment.circuitId,
        nodeRef: `${kind}:${segment.toElementId}`,
        domain: segment.domain,
      })
    }
    if (segment.wireAnchor) segment.wireAnchors = [segment.wireAnchor]
    // A shared vertical stem may depict several outgoing connections. Retain ALL identities;
    // never select or edit an arbitrary first branch.
    if (
      !segment.wireAnchor &&
      segment.circuitId &&
      segment.type === 'vertical' &&
      !segment.toElementId &&
      segment.fromElementId
    ) {
      const circuit = circuits.get(segment.circuitId)
      if (!circuit) continue
      // The last device a stem's cable passes: the shared part, then the devices of that stem.
      const lastTrunk = getTrunkDevicePath(circuit, segment.riserStem ?? 0).at(-1)
      if (lastTrunk && segment.fromElementId !== lastTrunk.id) continue
      // With manual risers every stem is its own cable: a stem's vertical depicts only that stem's roots.
      const stems = circuitHasRootStems(circuit)
      const stem = segment.riserStem ?? 0
      const targets = (circuit.branches ?? [])
        // A forked branch starts at its fork on another branch, not on the shared stem.
        .filter((b) => !b.dcBusId && !b.forkFrom && (!stems || (isOneWireRootRow(b) && getBranchStem(b) === stem)))
        .flatMap((b) => {
          const first = [
            ...(b.branchDevices ?? []).map((device) => `trunk-device:${device.id}`),
            // Module outputs start after the module, not on its shared input stem.
            ...b.endpointIds
              .filter((id) => !circuit.endpoints.find((endpoint) => endpoint.id === id)?.domoticaChildProps)
              .map((id) => `endpoint:${id}`),
          ]
          // The shared vertical stops at the first symbol on each branch. Later devices and
          // endpoints have distinct connections even when the branch continues in series.
          return first.slice(0, 1)
        })
      if (circuit.subCircuitIds?.length) targets.push(`bus-section:secondary-bus:${circuit.id}`)
      segment.wireAnchors = [...new Set(targets)].map((nodeRef) =>
        deriveWireAnchorKey({
          kind: 'circuit-section',
          circuitId: circuit.id,
          nodeRef,
          domain: segment.domain,
        })
      )
      if (!segment.wireAnchors.length && stems && stem > 0)
        segment.wireAnchors = [getEmptyRiserWireAnchor(circuit.id, segment.fromElementId!, stem, segment.domain)]
      if (segment.wireAnchors.length === 1) segment.wireAnchor = segment.wireAnchors[0]
    }
  }
  joinDirectFeedStubs(segments, buses)
}

/** A lone nested protection has no rail above it: its short incoming piece continues the feeder. */
function joinDirectFeedStubs(segments: WireSegment[], buses: ReturnType<typeof buildWireBusIndex>): void {
  if (!buses.directFeedByProtection.size) return
  const feederByCircuit = new Map<string, WireSegment>()
  for (const segment of segments) {
    const circuitId = segment.wireAnchor && secondaryBusFeederCircuitId(segment.wireAnchor)
    if (circuitId) feederByCircuit.set(circuitId, segment)
  }
  for (const segment of segments) {
    if (segment.fromElementType !== 'secondaryBus' || !segment.toElementId) continue
    const circuitId = buses.directFeedByProtection.get(segment.toElementId)
    const feeder = circuitId ? feederByCircuit.get(circuitId) : undefined
    if (!feeder?.wireAnchor) continue
    segment.wireAnchor = feeder.wireAnchor
    segment.wireAnchors = [feeder.wireAnchor]
    segment.cable = { ...feeder.cable }
  }
}

/** Authored run values apply to every visual piece of the connection, including export. */
export function applyWireRunsToSegments(
  segments: WireSegment[],
  runs: readonly WireRun[],
  defaultCableKind?: CableSpec['kind'],
  panels: Panel[] = [],
  installation?: Installation
): void {
  const buses = buildWireBusIndex(panels)
  const rails = railRunByGroup(buses, runs)
  const specifications = circuitWireSpecifications(panels, runs)
  markConductorMarkBranchPieces(segments)
  for (const segment of segments) {
    let anchors = segment.wireAnchor
      ? [segment.wireAnchor]
      : segment.wireAnchors ?? []
    // Cable taps no longer author the horizontal rail's specification.
    if (segment.type === 'mainBus' && segment.wireBusGroup)
      anchors = anchors.filter((anchor) => findWireRunForAnchor(runs, anchor)?.medium !== 'cable')
    if (!anchors.length) continue
    const group = buses.groupByAnchor.get(anchors[0]!) ?? segment.wireBusGroup
    const owner = findWireRunForAnchor(runs, anchors[0]!)
    if (group && (segment.type === 'mainBus' || owner?.medium !== 'cable')) {
      const railCable = rails.get(group)?.cable ?? buses.cableByGroup.get(group)
      if (railCable) {
        segment.cable = asRailCable(railCable)
        const rail = rails.get(group)
        if (segment.wireAnchor) {
          const lengthRun = owner?.segmentLengths?.[segment.wireAnchor] !== undefined ? owner : rail
          segment.wireLengthM = lengthRun?.segmentLengthSources?.[segment.wireAnchor] === 'estimated-stale'
            ? undefined : lengthRun?.segmentLengths?.[segment.wireAnchor]
        }
        hideRailDecorations(segment)
        continue
      }
    }
    const followsDefault = anchors.every(isProjectDefaultCableAnchor)
    const run = findWireRunForAnchor(runs, anchors[0]!)
    const appearance = run ? wireRunAppearance(run, anchors[0]!, specifications.get(anchors[0]!), defaultCableKind) : undefined
    if (!run || !anchors.every((anchor) => {
      const other = findWireRunForAnchor(runs, anchor)
      return other && wireRunAppearance(other, anchor, specifications.get(anchor), defaultCableKind) === appearance
    })) {
      if (followsDefault) segment.cable = resolveDerivedCircuitCable(segment.cable, defaultCableKind)
      const inherited = specifications.get(anchors[0]!)
      if (!run && inherited && anchors.every((anchor) => {
        const other = specifications.get(anchor)
        return other?.fireClass === inherited.fireClass && other?.route === inherited.route && other?.inTube === inherited.inTube
      }))
        applyWireInstallationSpecification(segment, inherited)
      if (anchors.every((anchor) => isRailFeederAnchor(anchor, buses))) {
        segment.cable = asRailCable(segment.cable)
        hideRailDecorations(segment)
      }
      continue
    }
    segment.cable = run.followsDefaultCable && followsDefault
      ? withProjectDefaultCableKind(run.cable, defaultCableKind ?? SEEDED_AC_CIRCUIT_CABLE_KIND)
      : { ...run.cable }
    const { wireRoute, inWall } = fromWireRunRoute(run.route)
    segment.wireMaterial = run.material
    segment.wireRoute = wireRoute
    segment.inTube = run.inTube
    segment.inWall = inWall
    const specification = specifications.get(anchors[0]!)
    if (specification) applyWireInstallationSpecification(segment, specification)
    segment.wireLengthM = segment.wireAnchor && run.segmentLengthSources?.[segment.wireAnchor] !== 'estimated-stale' ? run.segmentLengths?.[segment.wireAnchor] : undefined
    segment.wireLengthEstimated =
      segment.wireAnchor && run.segmentLengthSources?.[segment.wireAnchor] === 'estimated'
        ? true
        : undefined
    if (run.labels?.hideWireLabel !== undefined) segment.hideWireLabel = run.labels.hideWireLabel
    if (run.labels?.showFireClassLabel !== undefined)
      segment.showFireClassLabel = run.labels.showFireClassLabel
    if (run.labels?.showWireLengthLabel !== undefined)
      segment.showWireLengthLabel = run.labels.showWireLengthLabel
    // Tick marks belong to the toggled run alone; a shared stem needs every member run to opt in.
    // The branch piece of a stem's run has its own toggle.
    const marksKey = segment.conductorMarksBranchPiece ? 'showBranchConductorMarks' : 'showConductorMarks'
    if (anchors.every((anchor) => findWireRunForAnchor(runs, anchor)?.labels?.[marksKey] === true)) {
      const marks = resolveConductorMarks({
        cable: segment.cable,
        domain: segment.domain,
        circuitId: segment.circuitId ?? circuitIdFromWireAnchor(anchors[0]),
        panels,
        installation,
      })
      if (marks && !segment.trunkContinuation) segment.conductorMarks = marks
    }
    if (run.medium === 'busbar') hideRailDecorations(segment)
  }
  keepConductorMarksOnOnePiece(segments.filter((segment) => !segment.conductorMarksBranchPiece))
  stampConductorColours(segments, runs, panels, installation)
}

/** Horizontal pieces sharing an anchor with a vertical piece: a stem's first branch. */
function markConductorMarkBranchPieces(segments: readonly WireSegment[]): void {
  const anchorsOf = (segment: WireSegment) =>
    segment.wireAnchor ? [segment.wireAnchor] : segment.wireAnchors ?? []
  const stemAnchors = new Set(
    segments
      .filter((segment) => segment.startPoint.x === segment.endPoint.x && segment.startPoint.y !== segment.endPoint.y)
      .flatMap(anchorsOf)
  )
  for (const segment of segments) {
    const horizontal = segment.startPoint.y === segment.endPoint.y && segment.startPoint.x !== segment.endPoint.x
    const rail = segment.type === 'mainBus' || segment.type === 'secondaryBus'
    if (horizontal && !rail && !segment.trunkContinuation && anchorsOf(segment).some((anchor) => stemAnchors.has(anchor)))
      segment.conductorMarksBranchPiece = true
  }
}

/**
 * A run can span several drawn pieces (a stem and its first branch share an anchor). Draw its
 * marks once: on the piece carrying the cable label, else a vertical piece, else the longest.
 */
function keepConductorMarksOnOnePiece(segments: WireSegment[]): void {
  const length = (segment: WireSegment) =>
    Math.abs(segment.endPoint.x - segment.startPoint.x) + Math.abs(segment.endPoint.y - segment.startPoint.y)
  const rank = (segment: WireSegment) =>
    (isWireLabelVisibleForSegment(segment) ? 2 : 0) + (segment.startPoint.x === segment.endPoint.x ? 1 : 0)
  const marked = segments
    .filter((segment) => segment.conductorMarks)
    .sort((left, right) => rank(right) - rank(left) || length(right) - length(left))
  const covered = new Set<string>()
  for (const segment of marked) {
    const anchors = segment.wireAnchor ? [segment.wireAnchor] : segment.wireAnchors ?? []
    if (anchors.every((anchor) => covered.has(anchor))) delete segment.conductorMarks
    else anchors.forEach((anchor) => covered.add(anchor))
  }
}

function hideRailDecorations(segment: WireSegment): void {
  delete segment.conductorMarks
  delete segment.conductorColours
  segment.hideWireLabel = true
  segment.showFireClassLabel = false
  segment.showWireLengthLabel = false
  segment.wireRoute = undefined
  segment.inWall = undefined
  segment.inTube = undefined
}
