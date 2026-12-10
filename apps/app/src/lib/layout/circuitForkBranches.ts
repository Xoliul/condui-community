import type { Circuit } from '@/types/schema'
import type { BranchLayout } from './wireSegments'
import { resolveOneWireBranchTopology } from '@/lib/eendraad/oneWireBranchTopology'
import { getBranchLabelOwners } from '@/lib/eendraad/circuitPointNumbering'
import { getEndpointLayoutXOffsets, calculateBranchWidth } from './bottomUpBranchWidths'
import type { CircuitRunPlan } from './circuitRunPlan'
import { getTrunkDeviceStem } from '@/lib/eendraad/trunkDeviceStems'
import { isRiserConverterDevice } from '@/lib/eendraad/oneWireRiserDevices'
import { getConverterOutputRootIds } from '@/lib/eendraad/stemConverters'
import { CIRCUIT_CONVERTER_OUTPUT_ROW_SPACING } from './circuitConverterGeometry'

/** Extra space after a symbol that legs fork from, leaving room either side of the tap. */
export const FORK_TAP_EXTRA_GAP = 30

export interface ForkBranchMetrics {
  branchLeadIn: number
  endpointSpacing: number
  applianceAfterSocketGap: number
  rowSpacing: number
  trunkDeviceSpacing: number
  /** Height one device on a riser's first gap (position 0) adds above that riser's first row: symbol plus spacing. */
  riserDeviceStep?: number
  bottomHeight?: (endpoints: Circuit['endpoints']) => number
  /** Clear height a row needs above itself (a converter's detached metadata card), as in rows without forks. */
  topReserve?: (endpoints: Circuit['endpoints']) => number
  /** Height a row's domotica module reaches above it, so the next row clears it. */
  rowGrowth?: (endpoints: Circuit['endpoints']) => number
  /** Paint below a row's wire; sizes the lift of a stem's first rows above its crossbar. */
  columnBottomExtent?: (endpoints: Circuit['endpoints']) => number
}

/** Runs of a circuit drawn in columns: each starts at `firstY` (or above its stem's crossbar) at its own riser x. */
export interface ForkRunLayout {
  plan: CircuitRunPlan
  /** Riser x offset from the trunk, one per run. */
  offsets: readonly number[]
  /** Split height above the breaker row when trunk devices sit under it; see `circuitRiserSplit.ts`. */
  splitRise?: number
}

interface PendingRow {
  id: string
  x: number
  stemX: number
  y: number
  sourceY: number
  run?: CircuitRunPlan['runs'][number]
  /** Set for a parallel leg: how far before and after its run it leaves and rejoins the host row. */
  parallel?: { beforeGap: number; afterGap: number }
}

interface ParallelGroup { first: number; last: number; center: number; splitX: number; joinX: number; rightEdge: number; extra: number }

/**
 * Plans the groups of contacts in parallel on one host row and shifts `offsets` (in place) so each run is centred on
 * its group's widest side. Legs leave and rejoin symmetrically around that centre, so the contacts of host and legs
 * form a rectangle. A run overlapping an earlier one is not widened (nesting is refused upstream).
 */
function planParallelGroups(
  legs: readonly { first: number; last: number; legOffsets: readonly number[] }[], offsets: number[],
  forkFollows: (index: number) => boolean, spacing: number, _anchorGap: (anchor: number) => number,
): ParallelGroup[] {
  const keys = new Map<string, { first: number; last: number; legSpan: number }>()
  for (const leg of legs) {
    const key = `${leg.first}:${leg.last}`
    const span = (leg.legOffsets.at(-1) ?? 0) - (leg.legOffsets[0] ?? 0)
    keys.set(key, { first: leg.first, last: leg.last, legSpan: Math.max(span, keys.get(key)?.legSpan ?? 0) })
  }
  const groups: ParallelGroup[] = []
  let reach = -1
  for (const group of [...keys.values()].sort((a, b) => a.first - b.first || a.last - b.last)) {
    const overlaps = group.first <= reach
    reach = Math.max(reach, group.last)
    const runSpan = (offsets[group.last] ?? 0) - (offsets[group.first] ?? 0)
    const span = overlaps ? runSpan : Math.max(runSpan, group.legSpan), extra = span - runSpan
    if (extra) {
      for (let index = group.first; index <= group.last; index++) offsets[index] = (offsets[index] ?? 0) + extra / 2
      for (let index = group.last + 1; index < offsets.length; index++) offsets[index] = (offsets[index] ?? 0) + extra
    }
    // Legs leave and rejoin most of a symbol step outside the contacts (Laurens, 2026-12-08: a tight box read as cramped).
    // The row widens where the neighbours would sit inside that margin; a fork after the group keeps a further half step.
    const margin = spacing * 0.8
    const clear = spacing * 0.35
    let center = ((offsets[group.first] ?? 0) + (offsets[group.last] ?? 0)) / 2
    const leftRoom = center - span / 2 - (group.first > 0 ? offsets[group.first - 1] ?? 0 : 0)
    const pushLeft = Math.max(0, margin + clear - leftRoom)
    let widened = extra + pushLeft
    if (pushLeft) for (let index = group.first; index < offsets.length; index++) offsets[index] = (offsets[index] ?? 0) + pushLeft
    center += pushLeft
    const rightEdge = center + span / 2
    const next = offsets[group.last + 1]
    const pushRight = next === undefined ? 0 : Math.max(0, margin + (forkFollows(group.last) ? spacing / 2 : clear) - (next - rightEdge))
    if (pushRight) for (let index = group.last + 1; index < offsets.length; index++) offsets[index] = (offsets[index] ?? 0) + pushRight
    widened += pushRight
    groups.push({ first: group.first, last: group.last, center, splitX: center - span / 2 - margin, joinX: rightEdge + margin, rightEdge, extra: widened })
  }
  return groups
}

/** Gap kept between a crossbar and the lowest note of a stem's first row (as in `circuitColumnRows`). */
const CROSSBAR_NOTE_CLEARANCE = 10

/** Production branch geometry, using the same symbol/label offsets as ordinary
 * rows. Iterative subtree reservations keep arbitrary-depth legs above their
 * parent; rightmost attachments sit lowest so stems cannot cross other legs.
 */
export function layoutCircuitForkBranches(
  circuit: Circuit, startX: number, startY: number, firstY: number, metrics: ForkBranchMetrics, runLayout?: ForkRunLayout
): BranchLayout[] {
  const topology = resolveOneWireBranchTopology({ ...circuit, branches: circuit.branches ?? [] })
  const byEndpoint = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  if (topology.byBranchId.size !== topology.branches.length) return topology.branches.map((item, index) => ({
    id: `branch-${circuit.id}-${index}`, storedBranchId: item.branch.id, circuitId: circuit.id, label: item.branch.label,
    trunkX: startX, trunkY: startY, branchX: startX, branchY: firstY - index * metrics.rowSpacing,
    branchWidth: metrics.branchLeadIn, endpoints: item.branch.endpointIds.flatMap((id) => byEndpoint.has(id) ? [byEndpoint.get(id)!] : []),
    isStraight: false, forkFrom: item.branch.forkFrom, forkUnresolved: true,
  }))
  const children = new Map<string, string[]>()
  const roots: string[] = []
  // Parallel legs sit directly above their host row; a leg whose run no longer resolves is drawn as a root row.
  const ownerBranch = new Map(topology.branches.flatMap((item) => item.branch.endpointIds.map((id) => [id, item.branch] as const)))
  const legsOf = new Map<string, string[]>()
  for (const item of topology.branches) {
    const run = item.branch.parallelTo
    const host = run ? ownerBranch.get(run.firstEndpointId) : undefined
    if (!run || !host || host.parallelTo || !host.endpointIds.includes(run.lastEndpointId)) continue
    legsOf.set(host.id, [...legsOf.get(host.id) ?? [], item.branch.id])
  }
  const legIds = new Set([...legsOf.values()].flat())
  for (const item of topology.branches) {
    if (legIds.has(item.branch.id)) continue
    // Unresolved imports stay visible as isolated rows; consumers withhold their
    // electrical connections. Never silently infer a permanent feed for them.
    if (item.parentBranchId && item.feed.kind !== 'unresolved') {
      const list = children.get(item.parentBranchId) ?? []
      list.push(item.branch.id); children.set(item.parentBranchId, list)
    } else roots.push(item.branch.id)
  }
  if (runLayout) {
    const position = new Map(runLayout.plan.rootIds.map((id, index) => [id, index]))
    roots.sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0))
  }
  const outputRoots = getConverterOutputRootIds(circuit) // output rows of a stem's widened converter keep the output spacing
  const order = [...roots]
  for (let index = 0; index < order.length; index++) order.push(...legsOf.get(order[index]!) ?? [], ...children.get(order[index]!) ?? [])
  // Numbered legs (after a changeover switch, or off an unswitched run) show a label; other legs share theirs and stay unlabelled.
  const labelOwners = getBranchLabelOwners(circuit)
  const heights = new Map<string, number>()
  const rowSpacing = new Map<string, number>()
  for (let index = order.length - 1; index >= 0; index--) {
    const id = order[index]!
    const endpoints = topology.byBranchId.get(id)!.branch.endpointIds.flatMap((endpointId) => byEndpoint.has(endpointId) ? [byEndpoint.get(endpointId)!] : [])
    const spacing = outputRoots.has(id) ? CIRCUIT_CONVERTER_OUTPUT_ROW_SPACING
      : Math.max(metrics.rowSpacing, (metrics.bottomHeight?.(endpoints) ?? 0) + 35, metrics.topReserve?.(endpoints) ?? 0) + (metrics.rowGrowth?.(endpoints) ?? 0)
    rowSpacing.set(id, spacing)
    heights.set(id, spacing + [...legsOf.get(id) ?? [], ...children.get(id) ?? []].reduce((sum, child) => sum + heights.get(child)!, 0))
  }
  // Per stem with several runs, the first rows of all its runs share one y above the stem's crossbar (at `firstY`).
  const liftByStem = new Map<number, number>()
  if (runLayout) {
    for (const stem of runLayout.plan.stems) {
      const runs = runLayout.plan.runs.filter((run) => run.stem === stem)
      if (runs.length < 2) continue
      liftByStem.set(stem, Math.max(metrics.rowSpacing, ...runs.map((run) => {
        const first = topology.byBranchId.get(roots[run.firstRoot]!)?.branch
        const endpoints = first?.endpointIds.flatMap((id) => byEndpoint.has(id) ? [byEndpoint.get(id)!] : []) ?? []
        return (metrics.columnBottomExtent?.(endpoints) ?? 0) + CROSSBAR_NOTE_CLEARANCE
      })))
    }
  }
  const runOfRoot = new Map<string, NonNullable<ForkRunLayout>['plan']['runs'][number]>()
  runLayout?.plan.runs.forEach((run) => {
    for (let index = run.firstRoot; index < run.firstRoot + run.rootCount; index++) runOfRoot.set(roots[index]!, run)
  })
  let rootY = firstY
  // A device's position counts the root rows of its own stem, so the rows are numbered per stem.
  const rowsOnStem = new Map<number, number>()
  const pending = roots.map((id, index) => {
    const run = runOfRoot.get(id)
    if (run && index === run.firstRoot) rootY = firstY - (liftByStem.get(run.stem) ?? 0) - (circuit.trunkDevices ?? []).filter((device) => getTrunkDeviceStem(device) === run.stem && device.trunkPosition === 0 && (run.stem > 0 || isRiserConverterDevice(device) || device.riserStem === 0)).length * (metrics.riserDeviceStep ?? 0)
    const y = rootY
    rootY -= heights.get(id)!
    const stem = topology.byBranchId.get(id)!.branch.stem ?? 0
    const stemIndex = rowsOnStem.get(stem) ?? 0
    rowsOnStem.set(stem, stemIndex + 1)
    rootY -= (circuit.trunkDevices ?? []).filter((device) => getTrunkDeviceStem(device) === stem && device.trunkPosition === stemIndex + 1).length * metrics.trunkDeviceSpacing
    const x = startX + (run ? runLayout!.offsets[run.column] ?? 0 : 0)
    return { id, x, stemX: x, y, sourceY: startY, run } as PendingRow
  })
  const result: BranchLayout[] = []
  for (let index = 0; index < pending.length; index++) {
    const item = pending[index]!
    const source = topology.byBranchId.get(item.id)!.branch
    const endpoints = source.endpointIds.flatMap((id) => byEndpoint.has(id) ? [byEndpoint.get(id)!] : [])
    const positions = new Map(source.endpointIds.map((id, endpointIndex) => [id, endpointIndex]))
    const legs = (children.get(item.id) ?? []).map((id, storedIndex) => ({
      id, storedIndex, endpointIndex: positions.get(topology.byBranchId.get(id)!.branch.forkFrom!.afterEndpointId)!,
    })).sort((a, b) => b.endpointIndex - a.endpointIndex || a.storedIndex - b.storedIndex)
    const parallelLegs = (legsOf.get(item.id) ?? []).map((id) => {
      const run = topology.byBranchId.get(id)!.branch.parallelTo!
      const legEndpoints = topology.byBranchId.get(id)!.branch.endpointIds.flatMap((endpointId) => byEndpoint.has(endpointId) ? [byEndpoint.get(endpointId)!] : [])
      const legOffsets = getEndpointLayoutXOffsets(legEndpoints, metrics.branchLeadIn, metrics.endpointSpacing, metrics.applianceAfterSocketGap)
      return { id, first: positions.get(run.firstEndpointId)!, last: positions.get(run.lastEndpointId)!, legOffsets }
    })
    const joins = new Set(parallelLegs.map((leg) => leg.last))
    // A tap gets an extra gap so a symbol can be dropped on either side of it. Where a parallel group rejoins and a
    // leg also forks, the gap doubles: the group joins first and the fork splits off further on, never at one point.
    const anchors = new Set([...legs.map((leg) => leg.endpointIndex), ...joins])
    const anchorGap = (anchor: number) => FORK_TAP_EXTRA_GAP * (joins.has(anchor) && legs.some((leg) => leg.endpointIndex === anchor) ? 2 : 1)
    const offsets = getEndpointLayoutXOffsets(endpoints, metrics.branchLeadIn, metrics.endpointSpacing, metrics.applianceAfterSocketGap)
      .map((offset, endpointIndex) => offset + [...anchors].filter((anchor) => anchor < endpointIndex).reduce((sum, anchor) => sum + anchorGap(anchor), 0))
    // Contacts in parallel stack column by column: the run on the host row and every leg share one centre, and the
    // wider side sets the group's width. A narrower run is inset, and what follows the group moves out to match.
    const groups = planParallelGroups(parallelLegs, offsets, (anchor) => legs.some((fork) => fork.endpointIndex === anchor), metrics.endpointSpacing, anchorGap)
    const width = (endpoints.length ? calculateBranchWidth(endpoints, metrics.branchLeadIn, metrics.endpointSpacing, metrics.applianceAfterSocketGap) : metrics.branchLeadIn)
      + [...anchors].reduce((sum, anchor) => sum + anchorGap(anchor), 0) + groups.reduce((sum, group) => sum + group.extra, 0)
    result.push({
      id: `branch-${circuit.id}-${topology.byBranchId.get(item.id)!.index}`, storedBranchId: item.id,
      circuitId: circuit.id, label: item.parallel || source.forkFrom && labelOwners.get(source.id) !== source.id ? '' : source.label,
      ...(outputRoots.has(source.id) ? { converterOutput: true as const } : {}),
      trunkX: item.stemX, trunkY: item.sourceY, branchX: item.x, branchY: item.y,
      branchWidth: width, endpoints, isStraight: false, forkFrom: source.forkFrom,
      forkUnresolved: topology.byBranchId.get(item.id)!.feed.kind === 'unresolved',
      // Numbered legs line their label up with the root labels at the circuit trunk.
      ...(item.parallel ? { parallelTo: { ...source.parallelTo!, ...item.parallel } } : {}),
      ...(source.forkFrom ? { labelX: item.run ? startX + (runLayout!.offsets[item.run.column] ?? 0) : startX } : {}),
      ...(item.run ? { column: { index: item.run.column, startRow: item.run.startRow, count: item.run.rowCount, crossbarY: firstY, kind: item.run.kind, stem: item.run.stem, ...(runLayout?.splitRise ? { splitRise: runLayout.splitRise } : {}) } } : {}),
      ...(anchors.size ? { endpointXOffsets: offsets } : {}),
    })
    let nextY = item.y - rowSpacing.get(item.id)!
    const afterX = (index: number) => offsets[index + 1] ?? (offsets[index] ?? 0) + metrics.endpointSpacing + anchorGap(index)
    for (const leg of parallelLegs) {
      const group = groups.find((entry) => entry.first === leg.first && entry.last === leg.last)!
      // The leg's contacts sit centered on the group, like the run's contacts on the host row.
      const legMid = ((leg.legOffsets[0] ?? 0) + (leg.legOffsets.at(-1) ?? 0)) / 2
      pending.push({ id: leg.id, x: item.x + group.center - legMid, stemX: item.x + group.splitX, y: nextY, sourceY: item.y, run: item.run,
        parallel: { beforeGap: (offsets[leg.first] ?? 0) - group.splitX, afterGap: group.joinX - (offsets[leg.last] ?? 0) } })
      nextY -= heights.get(leg.id)!
    }
    for (const leg of legs) {
      const fromX = offsets[leg.endpointIndex] ?? 0
      const nextX = afterX(leg.endpointIndex)
      // The stem taps midway between the two parent points (two thirds of the way from a parallel group's last column, so past its join); the
      // leg's first symbol sits directly above the next parent point so stacked runs share columns.
      const group = groups.find((entry) => entry.last === leg.endpointIndex)
      const stemX = item.x + (group ? group.rightEdge + (nextX - group.rightEdge) * 2 / 3 : fromX + (nextX - fromX) / 2)
      const legEndpoints = topology.byBranchId.get(leg.id)!.branch.endpointIds.flatMap((id) => byEndpoint.has(id) ? [byEndpoint.get(id)!] : [])
      const firstOffset = getEndpointLayoutXOffsets(legEndpoints, metrics.branchLeadIn, metrics.endpointSpacing, metrics.applianceAfterSocketGap)[0]
      pending.push({ id: leg.id, x: firstOffset == null ? stemX : item.x + nextX - firstOffset, stemX, y: nextY, sourceY: item.y, run: item.run })
      nextY -= heights.get(leg.id)!
    }
  }
  return result
}
