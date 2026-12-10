/**
 * Parallel (OR) switching in the one-wire: pure model helpers. Design: apps/app/docs/context/future/onewire-parallel-switching.md.
 *
 * A parallel contact is a "leg" branch: an ordinary branch holding only contacts plus `parallelTo`, the contiguous run of
 * contacts in a host branch it is in parallel with (`Branch.parallelTo`). Nothing here touches the store or mutates its input.
 *
 * Only explicit `circuit.branches` are read. Existing readers (`trunkDeviceStems`, `circuitPointNumbering`, layout) still
 * treat every branch without `forkFrom` as a root row; until they learn `parallelTo` the link commands stay out of the
 * editor and the MCP. The helpers in this file never count legs as roots.
 */
import type { Branch, Circuit, Endpoint, TrunkDevice } from '@/types/schema'
import { cloneValue } from '@/utils/cloneValue'

export type ParallelRun = NonNullable<Branch['parallelTo']>
export type ParallelBranch = Branch
export type ParallelCircuit = Circuit

export type ParallelLinkRefusal =
  | 'no-branches' | 'unknown-endpoint'
  | 'different-circuit' // the target is not in this circuit
  | 'not-a-contact' // the source, or something in the run, is not a contact
  | 'source-not-first' | 'target-downstream' // downstream includes the source itself
  | 'nested-leg' | 'source-hosts-leg' | 'no-contact-before-target' | 'not-ac-final-branch'
  | 'source-on-riser' // would empty a riser stem: its devices and cable need a row
  | 'overlapping-run' // the run partly overlaps the run of an existing leg

export type ParallelLinkCheck = { ok: true; run: ParallelRun } | { ok: false; reason: ParallelLinkRefusal }
export type ParallelLinkResult = { ok: true; circuit: ParallelCircuit } | { ok: false; reason: ParallelLinkRefusal }

const CONTACT_SYMBOLS = new Set(['motion_detector', 'light_sensor', 'contact', 'switch_impulse'])
const NEVER_CONTACT_SYMBOLS = new Set(['smoke_detector', 'relay', 'domotica'])
const DC_SYMBOLS = new Set(['transformer', 'rectifier', 'inverter', 'dc_dc_converter'])

export const isParallelLeg = (branch: Pick<Branch, 'parallelTo'>): boolean => !!branch.parallelTo

/** A row fed from the trunk or a riser: neither a fork leg nor a parallel leg. */
export const isOneWireRootRow = (branch: Pick<Branch, 'forkFrom' | 'parallelTo'>): boolean => !branch.forkFrom && !branch.parallelTo

/** The endpoint a non-root branch hangs from: a fork's attachment, or the first contact of a leg's run. */
export const getBranchParentEndpointId = (branch: Pick<Branch, 'forkFrom' | 'parallelTo'>): string | undefined =>
  branch.forkFrom?.afterEndpointId ?? branch.parallelTo?.firstEndpointId

/** Switches, pushbuttons and detectors; never a smoke detector, a relay or domotica (a relay is a load). */
export function isParallelContact(endpoint: Pick<Endpoint, 'type' | 'symbol'>): boolean {
  if (endpoint.type === 'domotica' || NEVER_CONTACT_SYMBOLS.has(endpoint.symbol ?? '')) return false
  // The symbol decides when there is one: editing a switch's symbol to a light leaves `type` behind as 'switch'.
  if (endpoint.symbol) return endpoint.symbol.startsWith('switch') || CONTACT_SYMBOLS.has(endpoint.symbol)
  return endpoint.type === 'switch'
}

const isRoot = (branch: ParallelBranch): boolean => !branch.forkFrom && !branch.parallelTo && !branch.dcBusId
const stemOf = (branch: Branch): number => branch.stem ?? 0
const ownerOf = (branches: readonly ParallelBranch[], endpointId: string) => branches.find((branch) => branch.endpointIds.includes(endpointId))

/** Index range of a run in its host branch, or null when it is not a valid contiguous run of contacts. */
function resolveRun(branches: readonly ParallelBranch[], endpoints: ReadonlyMap<string, Endpoint>, run: ParallelRun) {
  const host = ownerOf(branches.filter((branch) => !branch.parallelTo), run.firstEndpointId)
  if (!host) return null
  const first = host.endpointIds.indexOf(run.firstEndpointId)
  const last = host.endpointIds.indexOf(run.lastEndpointId)
  if (last < first || last < 0) return null
  const members = host.endpointIds.slice(first, last + 1)
  return members.every((id) => { const endpoint = endpoints.get(id); return !!endpoint && isParallelContact(endpoint) }) ? { host, first, last, members } : null
}

export function getParallelLegs(circuit: ParallelCircuit, hostBranchId?: string): ParallelBranch[] {
  const branches = circuit.branches ?? []
  const legs = branches.filter(isParallelLeg)
  if (hostBranchId === undefined) return legs
  return legs.filter((leg) => ownerOf(branches.filter((branch) => !branch.parallelTo), leg.parallelTo!.firstEndpointId)?.id === hostBranchId)
}

/** Everything fed after the source: its branch from the source on, and every fork hanging from there, recursively. */
function downstreamEndpointIds(branches: readonly ParallelBranch[], sourceBranch: ParallelBranch, sourceId: string): Set<string> {
  const result = new Set<string>()
  const pending = sourceBranch.endpointIds.slice(sourceBranch.endpointIds.indexOf(sourceId))
  while (pending.length) {
    const id = pending.pop()!
    if (result.has(id)) continue
    result.add(id)
    for (const fork of branches) if (fork.forkFrom?.afterEndpointId === id) pending.push(...fork.endpointIds)
  }
  return result
}

export function canLinkParallel(circuit: ParallelCircuit, sourceEndpointId: string, targetEndpointId: string): ParallelLinkCheck {
  const refuse = (reason: ParallelLinkRefusal): ParallelLinkCheck => ({ ok: false, reason })
  const branches = circuit.branches
  if (!branches) return refuse('no-branches')
  const endpoints = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const source = endpoints.get(sourceEndpointId)
  const sourceBranch = ownerOf(branches, sourceEndpointId)
  if (!source || !sourceBranch) return refuse('unknown-endpoint')
  const targetBranch = ownerOf(branches, targetEndpointId)
  const target = endpoints.get(targetEndpointId)
  if (!target || !targetBranch) return refuse(endpoints.has(targetEndpointId) ? 'unknown-endpoint' : 'different-circuit')
  if (sourceBranch.parallelTo || targetBranch.parallelTo) return refuse('nested-leg')
  if (!isParallelContact(source)) return refuse('not-a-contact')
  if (sourceBranch.endpointIds[0] !== sourceEndpointId) return refuse('source-not-first')
  if (downstreamEndpointIds(branches, sourceBranch, sourceEndpointId).has(targetEndpointId)) return refuse('target-downstream')
  const legs = branches.filter(isParallelLeg)
  const hostsLeg = legs.some((leg) => {
    const run = resolveRun(branches, endpoints, leg.parallelTo!)
    return !!run && run.members.includes(sourceEndpointId)
  })
  if (hostsLeg) return refuse('source-hosts-leg')

  // The run is the target itself when it is a contact, else the contact directly before the target load.
  let runId = targetEndpointId
  if (!isParallelContact(target)) {
    const before = targetBranch.endpointIds[targetBranch.endpointIds.indexOf(targetEndpointId) - 1]
    const beforeEndpoint = before ? endpoints.get(before) : undefined
    if (!beforeEndpoint || !isParallelContact(beforeEndpoint)) return refuse('no-contact-before-target')
    runId = beforeEndpoint.id
  }
  const run: ParallelRun = { firstEndpointId: runId, lastEndpointId: runId }
  const overlapping = legs.some((leg) => {
    const existing = leg.parallelTo!
    const range = resolveRun(branches, endpoints, existing)
    return !!range && range.members.includes(runId) && (existing.firstEndpointId !== runId || existing.lastEndpointId !== runId)
  })
  if (overlapping) return refuse('overlapping-run')

  const unsuitable = (branch: ParallelBranch) => !!branch.dcBusId || !!branch.branchDevices?.length ||
    branch.endpointIds.some((id) => DC_SYMBOLS.has(endpoints.get(id)?.symbol ?? ''))
  if (unsuitable(sourceBranch) || unsuitable(targetBranch)) return refuse('not-ac-final-branch')

  // A source root that stops being a root (removed, or turned into a fork) must not be the last row of a riser.
  const lastOfStem = isRoot(sourceBranch) && !branches.some((branch) => branch !== sourceBranch && isRoot(branch) && stemOf(branch) === stemOf(sourceBranch))
  if (lastOfStem && branches.some((branch) => stemOf(branch) > 0)) return refuse('source-on-riser')
  return { ok: true, run }
}

/** A root row that stops being a root: later `trunkPosition`s of its own stem count one root fewer. */
function shiftTrunkPositionsAfterRoot(devices: TrunkDevice[] | undefined, stem: number, ordinal: number): void {
  for (const device of devices ?? []) {
    if ((device.riserStem ?? 0) === stem && (device.trunkPosition ?? 0) > ordinal) device.trunkPosition -= 1
  }
}

/** Puts `sourceEndpointId` in parallel with the target (see the design, "Linking"). Returns a new circuit. */
export function linkParallel(
  circuit: ParallelCircuit, sourceEndpointId: string, targetEndpointId: string, options: { newBranchId: () => string },
): ParallelLinkResult {
  const check = canLinkParallel(circuit, sourceEndpointId, targetEndpointId)
  if (!check.ok) return check
  const next = cloneValue(circuit)
  const branches = next.branches!
  const source = ownerOf(branches, sourceEndpointId)!
  const host = ownerOf(branches, check.run.lastEndpointId)!
  const wasRoot = isRoot(source)
  const stem = stemOf(source)
  const ordinal = branches.filter((branch) => isRoot(branch) && stemOf(branch) === stem).indexOf(source)

  for (const fork of branches) {
    if (fork.forkFrom?.afterEndpointId === sourceEndpointId) fork.forkFrom = { afterEndpointId: check.run.lastEndpointId }
  }
  source.endpointIds = source.endpointIds.slice(1)
  const emptied = source.endpointIds.length === 0
  if (!emptied) {
    delete source.stem
    source.forkFrom = { afterEndpointId: check.run.lastEndpointId }
  }
  if (wasRoot) shiftTrunkPositionsAfterRoot(next.trunkDevices, stem, ordinal)
  const leg: ParallelBranch = { id: options.newBranchId(), label: host.label, endpointIds: [sourceEndpointId], parallelTo: check.run }
  const result = branches.filter((branch) => !(emptied && branch === source))
  let at = result.indexOf(host) + 1
  while (result[at]?.parallelTo) at++ // after the legs the host already has, so legs keep the order they were linked in
  result.splice(at, 0, leg)
  next.branches = result
  return { ok: true, circuit: next }
}

/**
 * Repairs legs after other edits: a leg whose run is gone, no longer contiguous, holds a non-contact or is reversed becomes a
 * root row appended at the end (its contacts are kept); an empty leg is removed. `trunkPosition`s are left alone.
 */
export function healParallelLegs(circuit: ParallelCircuit): { circuit: ParallelCircuit; healedLegIds: string[] } {
  if (!circuit.branches?.some(isParallelLeg)) return { circuit, healedLegIds: [] }
  const next = cloneValue(circuit)
  const endpoints = new Map(next.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const healedLegIds: string[] = []
  const kept: ParallelBranch[] = []
  const appended: ParallelBranch[] = []
  for (const branch of next.branches!) {
    if (!branch.parallelTo) { kept.push(branch); continue }
    if (branch.endpointIds.length === 0) continue
    const contactsOnly = branch.endpointIds.every((id) => { const endpoint = endpoints.get(id); return !!endpoint && isParallelContact(endpoint) })
    if (contactsOnly && resolveRun(next.branches!, endpoints, branch.parallelTo)) { kept.push(branch); continue }
    delete branch.parallelTo
    healedLegIds.push(branch.id)
    appended.push(branch)
  }
  next.branches = [...kept, ...appended]
  return { circuit: next, healedLegIds }
}

/**
 * OR-groups in front of a load, from the trunk down to the load, one per series position. A run with legs is one group:
 * the run's contacts followed by the contacts of every leg. Trunk devices are not included. A leg that holds several
 * contacts is flattened into its group. A run cut short by a fork inside it is read as ordinary series contacts.
 */
export function getControllingContacts(circuit: ParallelCircuit, loadEndpointId: string): string[][] {
  const branches = circuit.branches ?? []
  const endpoints = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const segments: string[][] = []
  let branch = ownerOf(branches, loadEndpointId)
  let end = branch ? branch.endpointIds.indexOf(loadEndpointId) : -1
  for (const seen = new Set<string>(); branch && !seen.has(branch.id); ) {
    seen.add(branch.id)
    segments.unshift(branch.endpointIds.slice(0, end))
    const attach = branch.forkFrom?.afterEndpointId
    const parent: ParallelBranch | undefined = attach ? ownerOf(branches, attach) : branch.parallelTo ? ownerOf(branches, branch.parallelTo.firstEndpointId) : undefined
    end = !parent ? -1 : attach ? parent.endpointIds.indexOf(attach) + 1 : parent.endpointIds.indexOf(branch.parallelTo!.firstEndpointId)
    branch = parent
  }
  const legsByLast = new Map<string, ParallelBranch[]>()
  const inRun = new Map<string, ParallelRun>()
  for (const leg of branches.filter(isParallelLeg)) {
    const run = resolveRun(branches, endpoints, leg.parallelTo!)
    if (!run) continue
    legsByLast.set(leg.parallelTo!.lastEndpointId, [...(legsByLast.get(leg.parallelTo!.lastEndpointId) ?? []), leg])
    for (const id of run.members) inRun.set(id, leg.parallelTo!)
  }
  const groups: string[][] = []
  for (const segment of segments) {
    segment.forEach((id, index) => {
      const endpoint = endpoints.get(id)
      if (!endpoint || !isParallelContact(endpoint)) return
      const run = inRun.get(id)
      if (!run || !segment.includes(run.lastEndpointId)) { groups.push([id]); return }
      if (run.lastEndpointId !== id) return
      const first = segment.indexOf(run.firstEndpointId)
      groups.push([...segment.slice(first, index + 1), ...(legsByLast.get(id) ?? []).flatMap((leg) => leg.endpointIds)])
    })
  }
  return groups
}

/**
 * After the contacts of a parallel group were copied, each into a row of its own (`copies`: source id → copy id): a copy row
 * that holds exactly the copies of a leg's contacts becomes a leg of the copied run, when the copied run is contiguous in one
 * row. Anything else stays an ordinary row. Returns the branches, or null when nothing changed.
 */
export function copyParallelLegs(circuit: ParallelCircuit, copies: ReadonlyMap<string, string>): ParallelBranch[] | null {
  const branches = circuit.branches
  if (!branches?.some(isParallelLeg)) return null
  const endpoints = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  let changed = false
  const next = branches.map((branch) => ({ ...branch }))
  for (const leg of branches.filter(isParallelLeg)) {
    const run = leg.parallelTo!
    const first = copies.get(run.firstEndpointId), last = copies.get(run.lastEndpointId)
    const members = leg.endpointIds.map((id) => copies.get(id))
    if (!first || !last || members.some((id) => !id)) continue
    const copyRow = next.find((branch) => !branch.parallelTo && !branch.forkFrom && branch.endpointIds.length === members.length && branch.endpointIds.every((id, index) => id === members[index]))
    if (!copyRow) continue
    const resolved = resolveRun(next, endpoints, { firstEndpointId: first, lastEndpointId: last })
    if (!resolved || resolved.host === copyRow) continue
    copyRow.parallelTo = { firstEndpointId: first, lastEndpointId: last }
    delete copyRow.stem
    next.splice(next.indexOf(copyRow), 1)
    let at = next.indexOf(resolved.host) + 1
    while (next[at]?.parallelTo) at++ // after the legs the copied host already has, like linkParallel
    next.splice(at, 0, copyRow)
    changed = true
  }
  return changed ? next : null
}
