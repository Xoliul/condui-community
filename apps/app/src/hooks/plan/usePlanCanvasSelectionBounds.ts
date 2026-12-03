import type { usePlanCanvasMarqueeSelection } from '@/hooks/plan/usePlanCanvasMarqueeSelection'
import { useCallback } from 'react'
import { usePlanDragVisualStore } from '@/stores/planDragVisualStore'
import { useProjectStore } from '@/stores/projectStore'
import { resolvePlanMarqueePlacementOwner } from '@/lib/plan/planMarqueeSelection'
import type { Placement, Panel } from '@/types/schema'
import { isCableRoutesEnabled } from '@/lib/cableRouting/availability'
import { estimateCableRoutesCached } from '@/lib/cableRouting/cableRoutePlanWires'
import { selectedCableBounds } from '@/lib/cableRouting/cableRouteSelection'
import { resolvePanelForDistributionEndpoint } from '@/lib/plan/panelDistributionEndpoint'
import { getCanvasSelectionIdsOfType, hasCanvasSelectionItem } from '@/lib/ui/mixedCanvasSelection'
import { parseStairPointIds, parseWallPointIds } from '@/lib/plan/planCanvasPointSelection'
import {
  selectProjectElectricalInstallation,
  selectProjectElectricalPanels,
} from '@/lib/projectV2/electrical'

interface PlanCanvasSelectionBoundsOptions {
  viewportUI: import('zustand/vanilla').StoreApi<import('@/stores/uiStore').UIState>
  getPlacementsByFloor: (floorId: string) => (import('@/types/schema').Placement & {
    endpointId?: string | undefined
    trunkDeviceId?: string | undefined
    enclosureId?: string | undefined
    planLabel?: string | undefined
    junctionPanelLabel?: string | undefined
    isEarthing?: boolean | undefined
  })[]
  getPlacementWorldBoundsMemo: ReturnType<
    typeof usePlanCanvasMarqueeSelection
  >['getPlacementWorldBoundsMemo']
  getEndpointById: (id: string) => import('@/types/schema').Endpoint | undefined
}

export function usePlanCanvasSelectionBounds({
  viewportUI,
  getPlacementsByFloor,
  getPlacementWorldBoundsMemo,
  getEndpointById,
}: PlanCanvasSelectionBoundsOptions) {
  const handleGetSelectionBounds = useCallback(
    function () {
      const { selection } = viewportUI.getState()
      if (selection.ids.length === 0) return null
      // A selected cable: frame its runs on this floor, so F finds it.
      const project = useProjectStore.getState().currentProject
      const floorId = viewportUI.getState().activeFloorId
      if (isCableRoutesEnabled() && project && floorId) {
        const cableBounds = selectedCableBounds(
          selection,
          estimateCableRoutesCached(project).routes,
          floorId
        )
        if (cableBounds) return cableBounds
      }
      const tempDragPositions = usePlanDragVisualStore.getState().positions

      const floorIdForPlacements = viewportUI.getState().activeFloorId ?? ''
      const floorPlacements = getPlacementsByFloor(floorIdForPlacements)
      const store = useProjectStore.getState()
      const currentInst = store.currentProject
        ? selectProjectElectricalInstallation(store.currentProject)
        : undefined

      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      let found = false

      const selectedGraphicElementIds = new Set(
        getCanvasSelectionIdsOfType(selection, 'graphicElement')
      )
      if (selectedGraphicElementIds.size > 0) {
        const floor = store.getFloorById(floorIdForPlacements)
        for (const element of floor?.floorPlan?.graphicElements ?? []) {
          if (!selectedGraphicElementIds.has(element.id)) continue
          const angle = ((element.rotationDeg ?? 0) * Math.PI) / 180
          const halfWidth = element.width / 2
          const halfHeight = element.height / 2
          const corners = [
            [-halfWidth, -halfHeight],
            [halfWidth, -halfHeight],
            [halfWidth, halfHeight],
            [-halfWidth, halfHeight],
          ].map(([x, y]) => ({
            x: element.pos.x + (x ?? 0) * Math.cos(angle) - (y ?? 0) * Math.sin(angle),
            y: element.pos.y + (x ?? 0) * Math.sin(angle) + (y ?? 0) * Math.cos(angle),
          }))
          minX = Math.min(minX, ...corners.map((corner) => corner.x))
          minY = Math.min(minY, ...corners.map((corner) => corner.y))
          maxX = Math.max(maxX, ...corners.map((corner) => corner.x))
          maxY = Math.max(maxY, ...corners.map((corner) => corner.y))
          found = true
        }
      }

      const selectedWallPointIds = getCanvasSelectionIdsOfType(selection, 'wallPoint')
      const selectedWallPoints = parseWallPointIds(selectedWallPointIds)
      const selectedWallIds = new Set([
        ...getCanvasSelectionIdsOfType(selection, 'wall'),
        ...selectedWallPoints.keys(),
      ])
      const selectedStairPointIds = [
        ...getCanvasSelectionIdsOfType(selection, 'stairPoint'),
        ...selectedWallPointIds.filter((id) => id.startsWith('s|')),
      ]
      const selectedStairPoints = parseStairPointIds(selectedStairPointIds)
      const selectedStairIds = new Set([
        ...getCanvasSelectionIdsOfType(selection, 'stair'),
        ...selectedStairPoints.keys(),
      ])
      const floorGeometry = store.getFloorById(floorIdForPlacements)?.floorPlan
      for (const wall of floorGeometry?.walls ?? []) {
        if (!selectedWallIds.has(wall.id)) continue
        const halfThickness = (wall.thickness ?? 0) / 2
        const pointIndices = selectedWallPoints.get(wall.id)
        const points = pointIndices?.length
          ? wall.points.filter((_, index) => pointIndices.includes(index))
          : wall.points
        for (const point of points) {
          minX = Math.min(minX, point.x - halfThickness)
          minY = Math.min(minY, point.y - halfThickness)
          maxX = Math.max(maxX, point.x + halfThickness)
          maxY = Math.max(maxY, point.y + halfThickness)
          found = true
        }
      }
      for (const stair of floorGeometry?.stairs ?? []) {
        if (!selectedStairIds.has(stair.id)) continue
        const pointIndices = selectedStairPoints.get(stair.id)
        const points = pointIndices?.length
          ? stair.points.filter((_, index) => pointIndices.includes(index))
          : stair.points
        for (const point of points) {
          minX = Math.min(minX, point.x)
          minY = Math.min(minY, point.y)
          maxX = Math.max(maxX, point.x)
          maxY = Math.max(maxY, point.y)
          found = true
        }
      }

      if (selection.type === 'ground' && selection.ids.includes('ground')) {
        const earthingRow = floorPlacements.find(
          (row: Placement) => (row as Placement & { isEarthing?: boolean }).isEarthing
        )
        if (earthingRow) {
          const pos = tempDragPositions.get(earthingRow.id) ?? earthingRow.pos
          const bounds = getPlacementWorldBoundsMemo(
            pos,
            earthingRow.rotationDeg,
            earthingRow.scale,
            1,
            'earthing'
          )
          const width = bounds.right - bounds.left
          const height = bounds.bottom - bounds.top
          if (width > 0 && height > 0) {
            return { x: bounds.left, y: bounds.top, width, height }
          }
        }
        return null
      }

      floorPlacements.forEach((row: Placement) => {
        const placement = row as Placement & {
          endpointId?: string
          trunkDeviceId?: string
          junctionPanelLabel?: string
          isEarthing?: boolean
        }
        const pos = tempDragPositions.get(placement.id) ?? placement.pos

        if (placement.isEarthing) {
          if (!hasCanvasSelectionItem(selection, { id: 'ground', type: 'ground' })) return
          const bounds = getPlacementWorldBoundsMemo(
            pos,
            placement.rotationDeg,
            placement.scale,
            1,
            'earthing'
          )
          minX = Math.min(minX, bounds.left)
          minY = Math.min(minY, bounds.top)
          maxX = Math.max(maxX, bounds.right)
          maxY = Math.max(maxY, bounds.bottom)
          found = true
          return
        }

        // Junction panels: selection may contain trunkDevice ids (device ids) and/or the placement id.
        if (placement.junctionPanelLabel != null) {
          const jpLabel = placement.junctionPanelLabel
          const candidateItems: Array<{ id: string; type: 'placement' | 'trunkDevice' }> = [
            { id: placement.id, type: 'placement' },
          ]

          if (currentInst) {
            const labelMatchesJunction = (d: { type: string; label: string }) =>
              d.type === 'junction_panel' && d.label === jpLabel

            currentInst.mainSupply?.supplyTrunkDevices
              ?.filter(labelMatchesJunction)
              .forEach((d: { id: string }) => candidateItems.push({ id: d.id, type: 'trunkDevice' }))
            currentInst.groundTrunkDevices
              ?.filter(labelMatchesJunction)
              .forEach((d: { id: string }) => candidateItems.push({ id: d.id, type: 'trunkDevice' }))
            ;(store.currentProject
              ? selectProjectElectricalPanels(store.currentProject)
              : []
            ).forEach((panel: Panel) => {
              const circuits = [
                ...(panel.circuits ?? []),
                ...(panel.protections?.flatMap((pr) => pr.circuits ?? []) ?? []),
              ]
              circuits.forEach((c) =>
                c.trunkDevices
                  ?.filter(labelMatchesJunction)
                  .forEach((d: { id: string }) => candidateItems.push({ id: d.id, type: 'trunkDevice' }))
              )
            })
          }

          if (!candidateItems.some((item) => hasCanvasSelectionItem(selection, item))) return

          const bounds = getPlacementWorldBoundsMemo(
            pos,
            placement.rotationDeg,
            placement.scale,
            1,
            'junction_panel'
          )
          minX = Math.min(minX, bounds.left)
          minY = Math.min(minY, bounds.top)
          maxX = Math.max(maxX, bounds.right)
          maxY = Math.max(maxY, bounds.bottom)
          found = true
          return
        }

        // Keep persistent selection bounds in sync with marquee hit-testing for
        // both endpoint- and trunk-device-backed placements.
        const owner = resolvePlanMarqueePlacementOwner(
          placement,
          getEndpointById,
          (id) => store.getTrunkDeviceById(id)?.device
        )
        if (!owner) return

        const { endpoint, selectionIds, socketCount, symbol } = owner
        const candidateItems: Array<{
          id: string
          type: 'placement' | 'endpoint' | 'trunkDevice' | 'panel'
        }> = selectionIds.map((id) => ({
          id,
          type: id === placement.id ? 'placement' as const
            : id === placement.endpointId ? 'endpoint' as const
              : 'trunkDevice' as const,
        }))

        // Panel symbols: also include panel id so panel selection contributes to bounds
        if (endpoint?.symbol === 'panel_distribution' && store.currentProject) {
          const panel = resolvePanelForDistributionEndpoint(store.currentProject, endpoint)
          if (panel) candidateItems.push({ id: panel.id, type: 'panel' })
        }

        if (!candidateItems.some((item) => hasCanvasSelectionItem(selection, item))) return

        const bounds = getPlacementWorldBoundsMemo(
          pos,
          placement.rotationDeg,
          placement.scale,
          socketCount,
          symbol
        )
        minX = Math.min(minX, bounds.left)
        minY = Math.min(minY, bounds.top)
        maxX = Math.max(maxX, bounds.right)
        maxY = Math.max(maxY, bounds.bottom)
        found = true
      })

      if (!found) return null
      return {
        x: minX,
        y: minY,
        width: maxX - minX,
        height: maxY - minY,
      }
    },
    [getPlacementWorldBoundsMemo, getEndpointById, getPlacementsByFloor, viewportUI]
  )

  return { handleGetSelectionBounds }
}
