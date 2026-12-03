import type { Panel, Placement } from '@/types/schema'
import { getAllEndpoints } from '@/lib/eendraad/projectElectricalDomain'
import {
  getProjectElectricalPanels,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { getPanelDisplayName } from '@/utils/panelNames'

export interface PanelSearchResult {
  id: string
  name: string
  path: string
  placements: Placement[]
}

export interface EndpointSearchResult {
  kind: 'endpoint'
  id: string
  endpointIds: string[]
  panelId: string
  name: string
  path: string
  placements: Placement[]
}

export type FindPanelAndEndpointResult =
  | ({ kind: 'panel' } & PanelSearchResult)
  | EndpointSearchResult

const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase()

export function findPanels(
  project: ProjectWithOptionalV2Electrical & { project?: { locale?: string } },
  query: string
): PanelSearchResult[] {
  const roots = getProjectElectricalPanels(project)
  const endpoints = roots.flatMap(getAllEndpoints)
  const placementsByPanelId = new Map<string, Placement[]>()
  const legacyPlacementsByName = new Map<string, Placement[]>()
  for (const endpoint of endpoints) {
    if (endpoint.symbol !== 'panel_distribution' || !endpoint.placements?.length) continue
    const index = endpoint.panelId ? placementsByPanelId : legacyPlacementsByName
    const key = endpoint.panelId ?? endpoint.label
    if (key) index.set(key, [...(index.get(key) ?? []), ...endpoint.placements])
  }
  const panelsById = new Map<string, Panel>()
  const nameCounts = new Map<string, number>()
  const words = normalize(query).split(/\s+/).filter(Boolean)
  const results: PanelSearchResult[] = []
  const visit = (panels: Panel[], parents: string[]) => {
    for (const panel of panels) {
      panelsById.set(panel.id, panel)
      nameCounts.set(panel.name, (nameCounts.get(panel.name) ?? 0) + 1)
      const name = getPanelDisplayName(panel, project)
      const path = parents.join(' / ')
      const haystack = normalize(`${name} ${panel.name} ${path}`)
      const tokens = haystack.split(/[^\p{L}\p{N}]+/u)
      if (
        words.every((word) =>
          word.length === 1 && words.length > 1 ? tokens.includes(word) : haystack.includes(word)
        )
      ) {
        results.push({ id: panel.id, name, path, placements: [] })
      }
      visit(panel.subPanels ?? [], [...parents, name])
    }
  }
  visit(roots, [])
  for (const result of results) {
    const panel = panelsById.get(result.id)!
    const seen = new Set<string>()
    result.placements = [
      ...(placementsByPanelId.get(panel.id) ?? []),
      ...(nameCounts.get(panel.name) === 1 ? (legacyPlacementsByName.get(panel.name) ?? []) : []),
    ].filter((placement) => {
      if (seen.has(placement.id)) return false
      seen.add(placement.id)
      return true
    })
  }
  return results
}

/** Search panel names and labeled endpoints. Empty searches keep the existing panel list. */
export function findPanelAndEndpointResults(
  project: ProjectWithOptionalV2Electrical & { project?: { locale?: string } },
  query: string
): FindPanelAndEndpointResult[] {
  const panelResults: FindPanelAndEndpointResult[] = findPanels(project, query).map((result) => ({
    ...result,
    kind: 'panel' as const,
  }))
  const words = normalize(query).split(/\s+/).filter(Boolean)
  if (words.length === 0) return panelResults

  const roots = getProjectElectricalPanels(project)
  const endpointGroups = new Map<string, EndpointSearchResult>()
  const visit = (panels: Panel[], parents: string[]) => {
    for (const panel of panels) {
      const name = getPanelDisplayName(panel, project)
      const panelPath = [...parents, name]
      const circuits = [
        ...panel.circuits,
        ...panel.protections.flatMap((protection) => protection.circuits ?? []),
      ]

      for (const circuit of circuits) {
        const branchByEndpointId = new Map<string, string>()
        for (const branch of circuit.branches ?? []) {
          for (const endpointId of branch.endpointIds) {
            branchByEndpointId.set(endpointId, branch.label)
          }
        }

        for (const endpoint of circuit.endpoints) {
          const label = endpoint.label.trim()
          if (!label || endpoint.symbol === 'panel_distribution') continue
          const haystack = normalize(label)
          const tokens = haystack.split(/[^\p{L}\p{N}]+/u)
          if (
            !words.every((word) =>
              word.length === 1 && words.length > 1
                ? tokens.includes(word)
                : haystack.includes(word)
            )
          ) {
            continue
          }

          const branchLabel = branchByEndpointId.get(endpoint.id)
          const groupingKey = JSON.stringify([
            panel.id,
            circuit.id,
            normalize(label),
            branchLabel ? normalize(branchLabel) : endpoint.id,
          ])
          const context = [
            ...panelPath,
            circuit.code,
            branchLabel && normalize(branchLabel) !== normalize(label) ? branchLabel : '',
          ]
            .filter(Boolean)
            .join(' / ')
          const existing = endpointGroups.get(groupingKey)
          if (existing) {
            existing.endpointIds.push(endpoint.id)
            existing.placements.push(...(endpoint.placements ?? []))
            continue
          }

          endpointGroups.set(groupingKey, {
            kind: 'endpoint',
            id: groupingKey,
            endpointIds: [endpoint.id],
            panelId: panel.id,
            name: label,
            path: context,
            placements: [...(endpoint.placements ?? [])],
          })
        }
      }

      visit(panel.subPanels ?? [], panelPath)
    }
  }
  visit(roots, [])

  const endpointResults = [...endpointGroups.values()].map((result) => {
    const seen = new Set<string>()
    result.placements = result.placements.filter((placement) => {
      if (seen.has(placement.id)) return false
      seen.add(placement.id)
      return true
    })
    return result
  })
  return [...panelResults, ...endpointResults]
}
