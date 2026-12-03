/**
 * A symbol on a domotica output is drawn at its module, so it must be listed in the module's branch.
 * A child left in another branch is drawn detached, at the height of that other row.
 */
import type { Branch, Circuit, Endpoint } from '@/types/schema'

type CircuitShape = Pick<Circuit, 'endpoints' | 'branches'>

/** The endpoint plus everything on its outputs, nested modules included. */
function withDescendants(endpoints: readonly Endpoint[], rootIds: readonly string[]): Set<string> {
  const ids = new Set(rootIds)
  for (let grew = true; grew; ) {
    grew = false
    for (const endpoint of endpoints) {
      const parentId = endpoint.domoticaChildProps?.parentEndpointId
      if (parentId && ids.has(parentId) && !ids.has(endpoint.id)) {
        ids.add(endpoint.id)
        grew = true
      }
    }
  }
  return ids
}

/**
 * Branches with `movedIds` (and their outputs) listed in the branch of `moduleId`, after the last
 * symbol already on that module. Returns the input array when nothing has to move.
 */
export function moveIntoDomoticaModuleBranch(
  circuit: CircuitShape,
  movedIds: readonly string[],
  moduleId: string
): Branch[] | undefined {
  const branches = circuit.branches
  const target = branches?.find((branch) => branch.endpointIds.includes(moduleId))
  if (!branches || !target) return branches
  const moved = withDescendants(circuit.endpoints, movedIds)
  if (moved.has(moduleId)) return branches
  const strays = branches
    .filter((branch) => branch !== target)
    .flatMap((branch) => branch.endpointIds.filter((id) => moved.has(id)))
  if (!strays.length) return branches

  const onModule = withDescendants(circuit.endpoints, [moduleId])
  const straySet = new Set(strays)
  return branches.flatMap((branch) => {
    if (branch === target) {
      let after = branch.endpointIds.indexOf(moduleId)
      branch.endpointIds.forEach((id, index) => {
        if (onModule.has(id)) after = Math.max(after, index)
      })
      const endpointIds = [...branch.endpointIds]
      endpointIds.splice(after + 1, 0, ...strays)
      return [{ ...branch, endpointIds }]
    }
    if (!branch.endpointIds.some((id) => straySet.has(id))) return [branch]
    const endpointIds = branch.endpointIds.filter((id) => !straySet.has(id))
    return endpointIds.length || branch.keepEmpty ? [{ ...branch, endpointIds }] : []
  })
}

/** Output children listed outside their module's branch. */
export function findStrayDomoticaChildren(circuit: CircuitShape): Endpoint[] {
  const modules = new Set(
    circuit.endpoints.filter((endpoint) => endpoint.symbol === 'domotica').map((endpoint) => endpoint.id)
  )
  if (!modules.size) return []
  const branchOf = new Map(
    (circuit.branches ?? []).flatMap((branch) => branch.endpointIds.map((id) => [id, branch] as const))
  )
  return circuit.endpoints.filter((endpoint) => {
    const parentId = endpoint.domoticaChildProps?.parentEndpointId
    if (!parentId || !modules.has(parentId)) return false
    const own = branchOf.get(endpoint.id)
    const parents = branchOf.get(parentId)
    return !!own && !!parents && own !== parents
  })
}

/** Puts every stray output child back in its module's branch. Idempotent; mutates `circuit`. */
export function healDomoticaChildBranches(circuit: Circuit): boolean {
  let changed = false
  // A nested module can only be placed once its own parent is, hence the bounded repeat.
  for (let pass = 0; pass < circuit.endpoints.length; pass++) {
    const stray = findStrayDomoticaChildren(circuit)[0]
    if (!stray) break
    const branches = moveIntoDomoticaModuleBranch(circuit, [stray.id], stray.domoticaChildProps!.parentEndpointId)
    if (branches === circuit.branches) break
    circuit.branches = branches
    changed = true
  }
  return changed
}
