import type { ElementModelV2, LayerModelV2, ProjectV2 } from '@/types/projectV2'

/** The replacement floor's layer with the same role as a layer of the deleted floor. */
function counterpartLayerId(
  layerId: string,
  removed: LayerModelV2 | undefined,
  floorId: string,
  replacementFloorId: string,
  replacementLayers: readonly LayerModelV2[]
): string | undefined {
  const role = layerId.replace(floorId, '')
  return (
    replacementLayers.find((layer) => layer.id.replace(replacementFloorId, '') === role) ??
    replacementLayers.find(
      (layer) => removed && layer.kind === removed.kind && layer.systemId === removed.systemId
    )
  )?.id
}

function moveElement(
  element: ElementModelV2,
  floorId: string,
  replacementFloorId: string,
  isRemovedLayer: (layerId: string) => boolean,
  counterpart: (layerId: string) => string | undefined
): void {
  if (element.floorId === floorId) element.floorId = replacementFloorId
  // Imported symbols carry a copy of their placement next to the one in the panel tree.
  const placement = element.properties?.placement as { floorId?: unknown } | null | undefined
  if (placement && typeof placement === 'object' && placement.floorId === floorId)
    placement.floorId = replacementFloorId
  if (element.layerId && isRemovedLayer(element.layerId)) {
    const layerId = counterpart(element.layerId)
    if (layerId) element.layerId = layerId
    else delete element.layerId
  }
}

/**
 * Removes the layers and views of a floor that has just been deleted, with their scope entries, and
 * moves the elements that stay in the project onto the replacement floor. Collections without a
 * match keep their identity, so undo and collaboration patches describe only what changed.
 */
export function removeFloorRecords(
  project: ProjectV2,
  floorId: string,
  replacementFloorId: string
): void {
  const replacementLayers = project.layers.filter((layer) => layer.floorId === replacementFloorId)
  const layerIds = new Map(
    project.layers
      .filter((layer) => layer.floorId === floorId)
      .map((layer) => [layer.id, layer] as const)
  )
  const viewIds = new Set(
    project.views.filter((view) => view.floorId === floorId).map((view) => view.id)
  )

  for (const element of project.elements)
    moveElement(
      element,
      floorId,
      replacementFloorId,
      // A floor made in the editor has no stored layers, yet its elements carry the derived id.
      (layerId) => layerIds.has(layerId) || layerId.startsWith(`layer_${floorId}_`),
      (layerId) =>
        counterpartLayerId(
          layerId,
          layerIds.get(layerId),
          floorId,
          replacementFloorId,
          replacementLayers
        )
    )

  if (layerIds.size > 0) project.layers = project.layers.filter((layer) => !layerIds.has(layer.id))
  if (viewIds.size > 0) project.views = project.views.filter((view) => !viewIds.has(view.id))
  for (const view of project.views) {
    if (view.visibleLayerIds?.some((id) => layerIds.has(id)))
      view.visibleLayerIds = view.visibleLayerIds.filter((id) => !layerIds.has(id))
  }
  for (const scope of project.collaboration.scopes) {
    if (scope.layerIds.some((id) => layerIds.has(id)))
      scope.layerIds = scope.layerIds.filter((id) => !layerIds.has(id))
    if (scope.viewIds.some((id) => viewIds.has(id)))
      scope.viewIds = scope.viewIds.filter((id) => !viewIds.has(id))
  }
}
