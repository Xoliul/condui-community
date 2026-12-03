import type { ProjectV2, WireRun } from '@/types/projectV2'
import type { SupplyConnection } from '@/types/supplyAssembly'
import { selectProjectSupplyAssemblies } from '@/lib/projectV2/electrical'
import { deriveWireAnchorKey, editProjectWireRuns, selectProjectWireRuns } from '@/lib/projectV2/wireRuns'
import { cloneValue } from '@/utils/cloneValue'

const connectionKey = (connection: SupplyConnection, idMap: ReadonlyMap<string, string>) =>
  `${connection.pathRole}:${connection.endpoints
    .map(({ nodeId, portId }) => `${idMap.get(nodeId) ?? nodeId}:${portId}`)
    .sort()
    .join('|')}`

/**
 * After a DC-bus branch was duplicated, give each copied connection its own cable: the connection's
 * own wire properties and every wire run that carries one of the source connections are copied
 * (new run ids, members re-pointed at the copy's connections). The source connections and runs stay
 * untouched. `idMap` maps each source device id to its copy.
 */
export function copyDcBranchCables(
  project: ProjectV2,
  idMap: ReadonlyMap<string, string>,
  newId: () => string
): void {
  const copiedIds = new Set(idMap.values())
  for (const assembly of selectProjectSupplyAssemblies(project)) {
    const copies = new Map<string, SupplyConnection>()
    for (const connection of assembly.connections) {
      if (connection.endpoints.some(({ nodeId }) => copiedIds.has(nodeId)))
        copies.set(connectionKey(connection, new Map()), connection)
    }
    const anchorMap = new Map<string, string>()
    for (const source of assembly.connections) {
      if (!source.endpoints.some(({ nodeId }) => idMap.has(nodeId))) continue
      const copy = copies.get(connectionKey(source, idMap))
      if (!copy || copy.id === source.id) continue
      if (source.wireProperties && !copy.wireProperties) copy.wireProperties = cloneValue(source.wireProperties)
      anchorMap.set(
        deriveWireAnchorKey({ kind: 'supply-connection', assemblyId: assembly.id, connectionId: source.id }),
        deriveWireAnchorKey({ kind: 'supply-connection', assemblyId: assembly.id, connectionId: copy.id })
      )
    }
    if (!anchorMap.size || !selectProjectWireRuns(project).length) continue
    const runs = editProjectWireRuns(project)
    const claimed = new Set(runs.flatMap((run) => run.members))
    const added: WireRun[] = []
    for (const run of runs) {
      const members = run.members.flatMap((member) => {
        const copied = anchorMap.get(member)
        return copied && !claimed.has(copied) ? [copied] : []
      })
      if (members.length) added.push({ ...cloneValue(run), id: newId(), members })
    }
    runs.push(...added)
  }
}
