import {
  DOMOTICA_MAX_ENDPOINT_OUTPUTS,
  DOMOTICA_MIN_ENDPOINT_OUTPUTS,
} from '@/lib/domoticaLayout'
import { getDomoticaLineKey, getDomoticaNumberedRows } from './domoticaForkLegs'
import type { Circuit, Endpoint } from '@/types/schema'
import { clamp } from '@/lib/geometry'
import {
  getDomoticaOutputBaseLabel,
  resolveDomoticaRowLabel,
} from '@/lib/eendraad/domoticaRowLabel'
import { resolveSymbolPortsForWire } from '@/lib/symbols'
import { isEnergyConversionEndpointSymbol } from '@/lib/eendraad/endpointInsertAfter'
import { moveIntoDomoticaModuleBranch } from '@/lib/eendraad/domoticaBranchMembership'
import type { ElectricalDomain } from '@/types/schema'
import type { DropTarget } from '@/lib/layout/findDropTarget'

type DomoticaOutputGroup = 'control' | 'endpoint'
type DomoticaChildRef = NonNullable<Endpoint['domoticaChildProps']>

function normalizeOutputGroup(_group: DomoticaOutputGroup | undefined): 'endpoint' {
  return 'endpoint'
}

function normalizeDomoticaCount(value: number | undefined, fallback = DOMOTICA_MIN_ENDPOINT_OUTPUTS): number {
  const normalized = Number.isFinite(value) ? Math.trunc(value as number) : fallback
  return clamp(normalized, DOMOTICA_MIN_ENDPOINT_OUTPUTS, DOMOTICA_MAX_ENDPOINT_OUTPUTS)
}

function padSlots(ids: string[] | undefined, count: number): string[] {
  const next = [...(ids ?? [])]
  while (next.length < count) next.push('')
  return next.slice(0, count)
}

function getGroupSlots(parent: Endpoint, group: DomoticaOutputGroup, requestedIndex: number): string[] {
  const props = parent.domoticaProps ?? {}
  const baseCount =
    group === 'endpoint'
      ? normalizeDomoticaCount(props.endpointCount, DOMOTICA_MIN_ENDPOINT_OUTPUTS)
      : normalizeDomoticaCount(props.switchCount, DOMOTICA_MIN_ENDPOINT_OUTPUTS)
  const count = Math.max(
    baseCount,
    Math.min(DOMOTICA_MAX_ENDPOINT_OUTPUTS, Math.trunc(requestedIndex) + 1),
  )
  return padSlots(
    group === 'endpoint' ? props.endpointChildEndpointIds : props.controlChildEndpointIds,
    count,
  )
}

function setGroupSlots(
  parent: Endpoint,
  group: DomoticaOutputGroup,
  slots: string[],
): Endpoint {
  const props = parent.domoticaProps ?? {}
  const nextSlots = slots.slice(0, DOMOTICA_MAX_ENDPOINT_OUTPUTS)
  return {
    ...parent,
    domoticaProps: {
      ...props,
      ...(group === 'endpoint'
        ? {
            endpointCount: normalizeDomoticaCount(
              Math.max(props.endpointCount ?? DOMOTICA_MIN_ENDPOINT_OUTPUTS, nextSlots.length),
            ),
            endpointChildEndpointIds: nextSlots,
          }
        : {
            switchControlEnabled: true,
            switchCount: normalizeDomoticaCount(
              Math.max(props.switchCount ?? DOMOTICA_MIN_ENDPOINT_OUTPUTS, nextSlots.length),
            ),
            controlChildEndpointIds: nextSlots,
          }),
    },
  }
}

/**
 * Puts `movingId` on `requestedIndex`. An occupied target moves down with the outputs after it, only as
 * far as the first empty one; a symbol moving further down its own module moves them up into the gap
 * behind it instead. The module grows only when there is no gap to take the shift.
 * `slots` must no longer hold `movingId`; `sourceIndex` is where it was on this module.
 */
function insertMovingId(
  slots: string[],
  movingId: string,
  requestedIndex: number,
  sourceIndex: number,
): string[] | null {
  const targetIndex = Math.max(0, Math.min(Math.trunc(requestedIndex), DOMOTICA_MAX_ENDPOINT_OUTPUTS - 1))
  const next = padSlots(slots, Math.max(slots.length, targetIndex + 1))
  if (!next[targetIndex]) {
    next[targetIndex] = movingId
    return next
  }

  if (sourceIndex >= 0 && sourceIndex < targetIndex) {
    const gap = next.lastIndexOf('', targetIndex - 1)
    next.splice(gap, 1)
    next.splice(targetIndex - 1, 0, movingId)
    return next
  }

  const gap = next.indexOf('', targetIndex + 1)
  if (gap >= 0) next.splice(gap, 1)
  else if (next.length >= DOMOTICA_MAX_ENDPOINT_OUTPUTS) {
    // Full behind the target: close the gaps in front of it instead.
    const occupied = next.filter(Boolean)
    occupied.splice(occupied.indexOf(next[targetIndex]!), 0, movingId)
    return occupied.length > DOMOTICA_MAX_ENDPOINT_OUTPUTS ? null : padSlots(occupied, next.length)
  }
  next.splice(targetIndex, 0, movingId)
  return next
}

function getSlotsForParent(parent: Endpoint, group: DomoticaOutputGroup): string[] {
  const props = parent.domoticaProps ?? {}
  return group === 'endpoint'
    ? [...(props.endpointChildEndpointIds ?? [])]
    : [...(props.controlChildEndpointIds ?? [])]
}

function removeIdFromSlots(slots: string[], id: string): string[] {
  return slots.map((slotId) => (slotId === id ? '' : slotId))
}

function buildOutputIndexRemap(oldSlots: string[], newSlots: string[]): Map<number, number> {
  const oldIndexByRootId = new Map<string, number>()
  oldSlots.forEach((id, index) => {
    if (id) oldIndexByRootId.set(id, index)
  })

  const remap = new Map<number, number>()
  newSlots.forEach((id, newIndex) => {
    if (!id) return
    const oldIndex = oldIndexByRootId.get(id)
    if (oldIndex == null) return
    remap.set(oldIndex, newIndex)
  })
  return remap
}

function collectChildRefsForParents(
  parents: Endpoint[],
): Map<string, DomoticaChildRef> {
  const childRefById = new Map<string, DomoticaChildRef>()
  for (const parent of parents) {
    const endpointIds = parent.domoticaProps?.endpointChildEndpointIds ?? []
    endpointIds.forEach((id, index) => {
      if (id) childRefById.set(id, { parentEndpointId: parent.id, outputGroup: 'endpoint', outputIndex: index })
    })
    const controlIds = parent.domoticaProps?.controlChildEndpointIds ?? []
    controlIds.forEach((id, index) => {
      if (id) childRefById.set(id, { parentEndpointId: parent.id, outputGroup: 'control', outputIndex: index })
    })
  }
  return childRefById
}

function updateEndpointsForDomoticaParents(
  circuit: Circuit,
  updatedParents: Map<string, Endpoint>,
  outputIndexRemaps: Map<string, Map<number, number>>,
  explicitChildRefs: Map<string, DomoticaChildRef> = new Map(),
): Endpoint[] {
  const rootChildRefById = collectChildRefsForParents([...updatedParents.values()])

  return circuit.endpoints.map((endpoint) => {
    const updatedParent = updatedParents.get(endpoint.id)
    if (updatedParent) return updatedParent

    const explicitRef = explicitChildRefs.get(endpoint.id)
    if (explicitRef) return { ...endpoint, domoticaChildProps: explicitRef }

    const rootRef = rootChildRefById.get(endpoint.id)
    if (rootRef) return { ...endpoint, domoticaChildProps: rootRef }

    const currentRef = endpoint.domoticaChildProps
    if (!currentRef) return endpoint

    const remapKey = `${currentRef.parentEndpointId}:${currentRef.outputGroup}`
    const remappedIndex = outputIndexRemaps.get(remapKey)?.get(currentRef.outputIndex)
    if (remappedIndex != null) {
      return {
        ...endpoint,
        domoticaChildProps: {
          ...currentRef,
          outputIndex: remappedIndex,
        },
      }
    }

    return endpoint
  })
}

export function relabelDomoticaChildRows(circuit: Circuit): Endpoint[] {
  const nextById = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, { ...endpoint }]))
  const visited = new Set<string>()

  const labelParent = (parentId: string, ancestry: Set<string>) => {
    if (ancestry.has(parentId) || visited.has(parentId)) return
    const parent = nextById.get(parentId)
    if (parent?.symbol !== 'domotica' || !parent.domoticaProps) return
    visited.add(parentId)
    const nextAncestry = new Set(ancestry).add(parentId)

    const baseLabel = getDomoticaOutputBaseLabel(parent, circuit.code)
    const nestedChildIds: string[] = []

    const numbered = getDomoticaNumberedRows(circuit.endpoints, parent.id)
    const labelRowsForGroup = (ids: string[] | undefined, group: DomoticaOutputGroup) => {
      (ids ?? []).forEach((rootChildId, outputIndex) => {
        if (!rootChildId) return
        const rowChildren = circuit.endpoints.filter(
          (child) =>
            child.domoticaChildProps?.parentEndpointId === parent.id &&
            child.domoticaChildProps.outputGroup === normalizeOutputGroup(group) &&
            child.domoticaChildProps.outputIndex === outputIndex,
        )
        const orderedRowIds = [
          rootChildId,
          ...rowChildren.map((child) => child.id).filter((id) => id !== rootChildId),
        ]
        for (const childId of orderedRowIds) {
          const child = nextById.get(childId)
          if (!child) continue
          // A board's label is its name; the output reference belongs to the
          // module row and must not overwrite it, even when it looks like A1.
          const line = numbered.byEndpoint.get(childId)
          const rowLabel = resolveDomoticaRowLabel(baseLabel, line?.index ?? numbered.index(outputIndex),
            nextById.get(line?.rootId ?? rootChildId)?.domoticaRowLabel)
          if (child.symbol !== 'panel_distribution') child.label = rowLabel
          if (child.symbol === 'domotica' && child.domoticaProps) nestedChildIds.push(child.id)
        }
      })
    }

    labelRowsForGroup(parent.domoticaProps.endpointChildEndpointIds, 'endpoint')

    for (const nestedChildId of nestedChildIds) {
      labelParent(nestedChildId, nextAncestry)
    }
  }

  const modules = circuit.endpoints.filter(
    (endpoint) => endpoint.symbol === 'domotica' && endpoint.domoticaProps
  )
  const rootModules = modules.filter((endpoint) => {
    const parentId = endpoint.domoticaChildProps?.parentEndpointId
    return !parentId || nextById.get(parentId)?.symbol !== 'domotica'
  })
  for (const root of rootModules) labelParent(root.id, new Set())
  for (const module of modules) {
    if (!visited.has(module.id)) labelParent(module.id, new Set())
  }

  return circuit.endpoints.map((endpoint) => nextById.get(endpoint.id) ?? endpoint)
}

export function domoticaChildRefForBranchInsert(
  circuit: Circuit,
  insertAfterEndpointId: string | null | undefined,
  branchEndpointIds: string[] | null | undefined,
  /** The symbol the drop pointed at, which may end up behind the new one. */
  namedEndpointId?: string | null,
): DomoticaChildRef | null {
  if (!branchEndpointIds?.length) return null

  const endpointsById = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const insertIndex =
    insertAfterEndpointId === null
      ? 0
      : typeof insertAfterEndpointId === 'string'
        ? branchEndpointIds.indexOf(insertAfterEndpointId) + 1
        : branchEndpointIds.length
  const previous = typeof insertAfterEndpointId === 'string'
    ? endpointsById.get(insertAfterEndpointId)?.domoticaChildProps : undefined
  // A device placed in front of the named symbol joins that symbol's line. The stored row mixes legs
  // with the main run, so the row neighbour may be on another line.
  const behind = typeof namedEndpointId === 'string' && branchEndpointIds.indexOf(namedEndpointId) >= insertIndex
    ? endpointsById.get(namedEndpointId)?.domoticaChildProps : undefined
  if (behind && !(previous && isSameOutputLine(previous, behind))) return { ...behind }
  if (previous) return { ...previous }

  // When an in-between device is clamped before the first child on a Domotica
  // output, inherit that child's row. Otherwise the new endpoint remains on
  // the ordinary branch and is laid out on top of the module's output symbol.
  const nextRef = endpointsById.get(branchEndpointIds[insertIndex] ?? '')?.domoticaChildProps
  if (nextRef) return { ...nextRef }

  const insertAfterIndex = insertIndex - 1
  const searchEnd = insertAfterIndex
  for (let index = searchEnd; index >= 0; index -= 1) {
    const ref = endpointsById.get(branchEndpointIds[index]!)?.domoticaChildProps
    if (ref) return { ...ref }
  }
  return null
}

function isSameOutputLine(left: DomoticaChildRef, right: DomoticaChildRef): boolean {
  return left.parentEndpointId === right.parentEndpointId && left.outputGroup === right.outputGroup &&
    left.outputIndex === right.outputIndex &&
    getDomoticaLineKey({ domoticaChildProps: left }) === getDomoticaLineKey({ domoticaChildProps: right })
}

export function domoticaChildRefForEndpoint(
  circuit: Circuit,
  endpointId: string | null | undefined,
): DomoticaChildRef | null {
  if (!endpointId) return null
  const ref = circuit.endpoints.find((endpoint) => endpoint.id === endpointId)?.domoticaChildProps
  return ref ? { ...ref } : null
}

/** Keep the output's first-child reference on the head of an existing serial row. */
export function updateDomoticaChainHeadAfterInsert(
  circuit: Circuit,
  insertedEndpointId: string,
  beforeEndpointId: string | undefined,
): Endpoint[] {
  const inserted = circuit.endpoints.find((endpoint) => endpoint.id === insertedEndpointId)
  const ref = inserted?.domoticaChildProps
  if (!ref || !beforeEndpointId) return circuit.endpoints
  const oldHead = circuit.endpoints.find((endpoint) => endpoint.id === beforeEndpointId)
  const isHead = circuit.endpoints.some((endpoint) => endpoint.id === ref.parentEndpointId &&
    endpoint.domoticaProps?.endpointChildEndpointIds?.[ref.outputIndex] === beforeEndpointId)
  return circuit.endpoints.map((endpoint) => {
    // A typed row label is stored on the first symbol of the row, so it moves to the new first symbol.
    if (isHead && oldHead?.domoticaRowLabel && endpoint.id === insertedEndpointId)
      return { ...endpoint, domoticaRowLabel: oldHead.domoticaRowLabel }
    if (isHead && oldHead?.domoticaRowLabel && endpoint.id === beforeEndpointId) {
      const { domoticaRowLabel: _moved, ...rest } = endpoint
      return rest
    }
    if (endpoint.id !== ref.parentEndpointId) return endpoint
    const slots = endpoint.domoticaProps?.endpointChildEndpointIds
    if (slots?.[ref.outputIndex] !== beforeEndpointId) return endpoint
    const nextSlots = [...slots]
    nextSlots[ref.outputIndex] = insertedEndpointId
    return { ...endpoint, domoticaProps: { ...endpoint.domoticaProps, endpointChildEndpointIds: nextSlots } }
  })
}

/** Back to the output itself, for a drop that reached the last symbol's "after" zone over the output wire. */
export function restoreDomoticaWireRowTarget(target: DropTarget): DropTarget {
  if (!target.domoticaWireRow) return target
  const { domoticaWireRow: row, domoticaChildDropIntent: _intent, branchId: _branchId, ...rest } = target
  return {
    ...rest,
    endpointId: row.moduleId,
    insertAfterEndpointId: row.moduleId,
    domoticaOutput: { group: 'endpoint', index: row.index },
  }
}

/** A converter on an occupied output belongs before that output's existing loads. */
export function resolveDomoticaConversionDropTarget(circuit: Circuit, dropTarget: DropTarget): DropTarget {
  const target = restoreDomoticaWireRowTarget(dropTarget)
  if (!target.domoticaOutput || !target.endpointId) return target
  const parent = circuit.endpoints.find((endpoint) => endpoint.id === target.endpointId)
  const childId = parent?.domoticaProps?.endpointChildEndpointIds?.[target.domoticaOutput.index]
  const branch = circuit.branches?.find((candidate) => childId && candidate.endpointIds.includes(childId))
  if (!childId || !branch) return target
  const index = branch.endpointIds.indexOf(childId)
  return {
    ...target,
    endpointId: childId,
    branchEndpoints: branch.endpointIds,
    insertAfterEndpointId: index > 0 ? branch.endpointIds[index - 1] : null,
    domoticaOutput: undefined,
    domoticaChildDropIntent: 'insertBefore',
  }
}

/** Follow only the owning Domotica row, excluding sibling outputs and descendants. */
export function getDomoticaEndpointInputDomain(
  circuit: Circuit,
  endpointId: string,
  baseDomain: ElectricalDomain,
  ancestry: Set<string> = new Set(),
): ElectricalDomain {
  const endpoint = circuit.endpoints.find((candidate) => candidate.id === endpointId)
  const ref = endpoint?.domoticaChildProps
  if (ancestry.has(endpointId)) return baseDomain
  const nextAncestry = new Set(ancestry).add(endpointId)
  let domain = ref
    ? getDomoticaEndpointInputDomain(circuit, ref.parentEndpointId, baseDomain, nextAncestry)
    : baseDomain
  const branch = circuit.branches?.find((candidate) => candidate.endpointIds.includes(endpointId))
  const ordered = branch
    ? branch.endpointIds.flatMap((id) => circuit.endpoints.find((candidate) => candidate.id === id) ?? [])
    : circuit.endpoints
  for (const candidate of ordered) {
    if (candidate.id === endpointId) break
    const candidateRef = candidate.domoticaChildProps
    if (ref) {
      if (candidateRef?.parentEndpointId !== ref.parentEndpointId ||
          candidateRef.outputGroup !== ref.outputGroup || candidateRef.outputIndex !== ref.outputIndex) continue
    } else if (candidateRef) continue
    if (!candidate.symbol) continue
    const resolved = resolveSymbolPortsForWire(candidate.symbol, domain)
    if (resolved.matched && resolved.oppositePortDomain) domain = resolved.oppositePortDomain
  }
  return domain
}

export function insertDomoticaChildEndpoint(
  circuit: Circuit,
  childEndpointId: string,
  targetParentEndpointId: string,
  targetGroup: DomoticaOutputGroup,
  targetIndex: number,
  /** Symbols chained behind the child on its output that travel with it. */
  followerIds: readonly string[] = [],
): Circuit | null {
  const targetParent = circuit.endpoints.find((endpoint) => endpoint.id === targetParentEndpointId)
  const child = circuit.endpoints.find((endpoint) => endpoint.id === childEndpointId)
  if (!targetParent?.domoticaProps || !child) return null

  const endpointById = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const visitedAncestors = new Set<string>()
  let ancestor: Endpoint | undefined = targetParent
  while (ancestor) {
    if (ancestor.id === childEndpointId) return null
    if (visitedAncestors.has(ancestor.id)) return null
    visitedAncestors.add(ancestor.id)
    const parentId: string | undefined = ancestor.domoticaChildProps?.parentEndpointId
    ancestor = parentId ? endpointById.get(parentId) : undefined
  }

  const updatedParents = new Map<string, Endpoint>()
  const outputIndexRemaps = new Map<string, Map<number, number>>()

  for (const endpoint of circuit.endpoints) {
    if (!endpoint.domoticaProps) continue
    let parent = endpoint
    for (const group of ['endpoint', 'control'] as const) {
      const oldSlots = getSlotsForParent(parent, group)
      const withoutChild = removeIdFromSlots(oldSlots, childEndpointId)
      if (withoutChild.some((id, index) => id !== oldSlots[index])) {
        parent = setGroupSlots(parent, group, withoutChild)
        outputIndexRemaps.set(`${parent.id}:${group}`, buildOutputIndexRemap(oldSlots, withoutChild))
      }
    }
    if (parent !== endpoint) updatedParents.set(parent.id, parent)
  }

  const currentTargetParent = updatedParents.get(targetParent.id) ?? targetParent
  const normalizedGroup = normalizeOutputGroup(targetGroup)
  const oldTargetSlots = getGroupSlots(currentTargetParent, normalizedGroup, targetIndex)
  const sourceIndex = getSlotsForParent(targetParent, normalizedGroup).indexOf(childEndpointId)
  const inserted = insertMovingId(removeIdFromSlots(oldTargetSlots, childEndpointId), childEndpointId, targetIndex, sourceIndex)
  if (!inserted) return null
  const updatedTargetParent = setGroupSlots(currentTargetParent, normalizedGroup, inserted)
  updatedParents.set(updatedTargetParent.id, updatedTargetParent)
  outputIndexRemaps.set(
    `${updatedTargetParent.id}:${normalizedGroup}`,
    buildOutputIndexRemap(oldTargetSlots, inserted),
  )

  const childOutputIndex = inserted.indexOf(childEndpointId)
  if (childOutputIndex < 0) return null

  const childRef: DomoticaChildRef = {
    parentEndpointId: targetParentEndpointId,
    outputGroup: normalizedGroup,
    outputIndex: childOutputIndex,
  }
  const movedIds = [childEndpointId, ...followerIds]
  const endpoints = updateEndpointsForDomoticaParents(
    circuit,
    updatedParents,
    outputIndexRemaps,
    new Map(movedIds.map((id) => [id, childRef])),
  )
  const nextCircuit = {
    ...circuit,
    endpoints,
    branches: moveIntoDomoticaModuleBranch({ endpoints, branches: circuit.branches }, movedIds, targetParentEndpointId),
  }
  return {
    ...nextCircuit,
    endpoints: relabelDomoticaChildRows(nextCircuit),
  }
}

/**
 * Move an existing domotica child to a domotica output slot without creating a
 * copied endpoint. Occupied target slots use insert semantics: the moved child
 * takes the target position and the target plus following children shift down.
 */
export function reorderDomoticaChildEndpoint(
  circuit: Circuit,
  childEndpointId: string,
  targetParentEndpointId: string,
  targetGroup: DomoticaOutputGroup,
  targetIndex: number,
  followerIds: readonly string[] = [],
): Circuit | null {
  const child = circuit.endpoints.find((endpoint) => endpoint.id === childEndpointId)
  const sourceRef = child?.domoticaChildProps
  if (!child || !sourceRef) return null
  return insertDomoticaChildEndpoint(circuit, childEndpointId, targetParentEndpointId, targetGroup, targetIndex, followerIds)
}

/**
 * Next unique label for a domotica output child: base.1, base.2, … (base = parent label, e.g. D1).
 * Uses a single sequence for all children of this parent (control and output wires), so the first
 * control switch is D1.1 and the first output light is D1.2, not both D1.1.
 */
export function getNextDomoticaChildLabel(
  circuit: Circuit,
  parent: Endpoint,
  _group: 'endpoint' | 'control',
  outputIndex?: number
): string {
  const base = parent.label?.trim() || `${circuit.code}1`
  let rowLabelIndex = 1
  const scanRows = (ids: string[] | undefined, rowGroup: 'endpoint' | 'control'): string | null => {
    for (let index = 0; index < (ids?.length ?? 0); index++) {
      const id = ids?.[index]
      if (!id) continue
      const label = `${base}.${rowLabelIndex}`
      if (rowGroup === 'endpoint' && index === outputIndex) return label
      rowLabelIndex += 1
    }
    return null
  }
  return (
    scanRows(parent.domoticaProps?.endpointChildEndpointIds, 'endpoint') ??
    `${base}.${rowLabelIndex}`
  )
}

/**
 * Moves a symbol on an output, with `followerIds`, next to `anchorId` on another output (behind it, or
 * in front with `before`). Returns null when that is not what the move is, or not possible as a chain.
 */
export function chainDomoticaChild(
  circuit: Circuit,
  childId: string,
  anchorId: string,
  followerIds: readonly string[] = [],
  before = false,
): Circuit | null {
  const byId = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const child = byId.get(childId)
  const source = child?.domoticaChildProps
  const target = byId.get(anchorId)?.domoticaChildProps
  if (!child || !source || !target || child.symbol === 'domotica') return null
  const isOn = (endpoint: Endpoint, ref: DomoticaChildRef) =>
    endpoint.domoticaChildProps?.parentEndpointId === ref.parentEndpointId &&
    endpoint.domoticaChildProps.outputGroup === ref.outputGroup &&
    endpoint.domoticaChildProps.outputIndex === ref.outputIndex
  const moved = new Set([childId])
  for (const id of followerIds) {
    const follower = byId.get(id)
    if (follower && isOn(follower, source) &&
        follower.domoticaChildProps?.fork?.afterEndpointId === source.fork?.afterEndpointId &&
        follower.domoticaChildProps?.fork?.leg === source.fork?.leg) moved.add(id)
  }
  if (moved.has(anchorId) || isOn(child, target)) return null
  // A board stays last on its output, and a leg must keep the symbol it starts after.
  if (circuit.endpoints.some((endpoint) =>
    (endpoint.symbol === 'panel_distribution' && (isOn(endpoint, source) || isOn(endpoint, target))) ||
    (moved.has(endpoint.domoticaChildProps?.fork?.afterEndpointId ?? '') && !moved.has(endpoint.id))))
    return null

  const order = (circuit.branches ?? []).flatMap((branch) => branch.endpointIds)
  const nextHead = order.find((id) => !moved.has(id) && byId.has(id) && isOn(byId.get(id)!, source))
  const movesHead = byId.get(source.parentEndpointId)
    ?.domoticaProps?.endpointChildEndpointIds?.[source.outputIndex] === childId
  const rowLabel = movesHead ? child.domoticaRowLabel : undefined

  const movedIds = order.filter((id) => moved.has(id))
  const branches = circuit.branches?.map((branch) => {
    const ids = branch.endpointIds.filter((id) => !moved.has(id))
    const at = ids.indexOf(anchorId)
    if (at >= 0) ids.splice(before ? at : at + 1, 0, ...movedIds)
    return { ...branch, endpointIds: ids }
  }).filter((branch) => branch.endpointIds.length || branch.keepEmpty)
  const updated = circuit.endpoints.map((endpoint) => {
    if (moved.has(endpoint.id)) {
      const { domoticaRowLabel: _left, ...rest } = endpoint
      return { ...rest, domoticaChildProps: { ...target } }
    }
    if (movesHead && endpoint.id === source.parentEndpointId) {
      const slots = [...(endpoint.domoticaProps?.endpointChildEndpointIds ?? [])]
      slots[source.outputIndex] = nextHead ?? ''
      return { ...endpoint, domoticaProps: { ...endpoint.domoticaProps, endpointChildEndpointIds: slots } }
    }
    return rowLabel && endpoint.id === nextHead ? { ...endpoint, domoticaRowLabel: rowLabel } : endpoint
  })
  // Cable lookup reads an output's symbols in circuit order, so that order follows the branch.
  const endpoints = updated.filter((endpoint) => !moved.has(endpoint.id))
  endpoints.splice(
    endpoints.findIndex((endpoint) => endpoint.id === anchorId) + (before ? 0 : 1),
    0,
    ...movedIds.flatMap((id) => updated.find((endpoint) => endpoint.id === id) ?? [])
  )
  let next = { ...circuit, endpoints, branches }
  if (before)
    next = { ...next, endpoints: updateDomoticaChainHeadAfterInsert(next, movedIds[0]!, anchorId) }
  return { ...next, endpoints: relabelDomoticaChildRows(next) }
}

/**
 * What a move over an output wire (`target.domoticaWireRow`) means for the dragged symbol:
 * - already on that row: the drop behind its last symbol, which leaves it where it is;
 * - a converter: in front of the row's first symbol, as when it is dropped from the library;
 * - a symbol of another output that cannot travel as a chain (module, board, leg start), a fuse or
 *   breaker: the output itself, so the output rules apply;
 * - anything else: the drop behind the row's last symbol.
 */
export function resolveDomoticaWireRowMove(
  circuit: Circuit,
  target: DropTarget,
  draggedId: string,
  selectedIds: readonly string[],
): DropTarget {
  const row = target.domoticaWireRow!
  const dragged = circuit.endpoints.find((endpoint) => endpoint.id === draggedId)
  const source = dragged?.domoticaChildProps
  if (selectedIds.includes(target.endpointId!) ||
      (source?.parentEndpointId === row.moduleId && source.outputIndex === row.index))
    return target
  if (isEnergyConversionEndpointSymbol(dragged?.symbol))
    return resolveDomoticaConversionDropTarget(circuit, target)
  if (dragged?.symbol === 'mcb' || dragged?.symbol === 'fuse' ||
      (source && !chainDomoticaChild(circuit, draggedId, target.endpointId!, selectedIds.filter((id) => id !== draggedId))))
    return restoreDomoticaWireRowTarget(target)
  return target
}

/**
 * A converter moved onto the drop-after zone of a lamp on another output goes in front of the row's
 * first lamp, as it does when dropped there from the library.
 */
export function resolveDomoticaConverterRowMove(circuit: Circuit, target: DropTarget, draggedId: string): DropTarget {
  const byId = (id: string) => circuit.endpoints.find((endpoint) => endpoint.id === id)
  const dragged = byId(draggedId)
  const source = dragged?.domoticaChildProps
  const row = byId(target.endpointId ?? '')?.domoticaChildProps
  if (target.domoticaChildDropIntent !== 'insertAfter' || !source || !row ||
      (source.parentEndpointId === row.parentEndpointId && source.outputIndex === row.outputIndex) ||
      !isEnergyConversionEndpointSymbol(dragged.symbol)) return target
  const ids = target.branchEndpoints ?? []
  const lamp = ids.find((id) => {
    const ref = byId(id)?.domoticaChildProps
    return ref?.parentEndpointId === row.parentEndpointId && ref.outputIndex === row.outputIndex &&
      byId(id)!.type === 'light_point'
  })
  if (!lamp) return target
  const at = ids.indexOf(lamp)
  return { ...target, endpointId: lamp, insertAfterEndpointId: at > 0 ? ids[at - 1] : null,
    domoticaChildDropIntent: 'insertBefore' }
}
