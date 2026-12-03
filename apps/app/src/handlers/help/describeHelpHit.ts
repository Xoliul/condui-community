import type { HelpHit } from '@/lib/help/helpTargets'
import { topicForSelection, topicForSymbol } from '@/lib/help/helpSubjects'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { getSymbolById } from '@/lib/symbols'
import { useProjectStore } from '@/stores/projectStore'
import { useUIStore } from '@/stores/uiStore'

type Panels = ReturnType<typeof getProjectElectricalPanels>

function endpointSymbolForPlacement(panels: Panels, placementId: string): string | undefined {
  for (const panel of panels) {
    for (const circuit of panel.circuits) {
      const endpoint = circuit.endpoints?.find((candidate) => candidate.placements?.some((p) => p.id === placementId))
      if (endpoint) return endpoint.symbol
    }
    const nested = endpointSymbolForPlacement(panel.subPanels ?? [], placementId)
    if (nested) return nested
  }
  return undefined
}

/** The catalogue symbol behind a project element id, if it has one. */
function symbolOfElement(elementId: string): string | undefined {
  const project = useProjectStore.getState()
  const symbol =
    project.getEndpointById(elementId)?.symbol ??
    project.getTrunkDeviceById(elementId)?.device.symbol ??
    project.getProtectionById(elementId)?.type.toLowerCase() ??
    (project.currentProject
      ? endpointSymbolForPlacement(getProjectElectricalPanels(project.currentProject), elementId)
      : undefined)
  return symbol && getSymbolById(symbol) ? symbol : undefined
}

export type DescribedHelpHit = HelpHit & { fromProperties?: boolean }

/**
 * Adds what the DOM cannot tell: which symbol a diagram part is, and, for the properties
 * panel, what is selected.
 */
export function describeHelpHit(hit: HelpHit): DescribedHelpHit {
  const fromProperties = hit.topicId === 'properties'
  const { selection } = useUIStore.getState()
  const elementId = hit.elementId ?? (fromProperties && selection.ids.length === 1 ? selection.ids[0] : undefined)
  const symbolId = hit.symbolId ?? (elementId ? symbolOfElement(elementId) : undefined)
  const base = fromProperties && selection.ids.length > 0 ? topicForSelection(selection.type) : hit.topicId
  // A section keeps its own topic; only generic hits are narrowed by their symbol.
  const generic = fromProperties || hit.elementId != null || hit.topicId === 'librarySymbol'
  const topicId = (generic && symbolId ? topicForSymbol(symbolId) : null) ?? base
  return { ...hit, topicId, ...(symbolId ? { symbolId } : {}), ...(fromProperties ? { fromProperties } : {}) }
}
