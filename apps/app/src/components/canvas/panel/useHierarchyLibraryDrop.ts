import { snapPanelGridColToFields } from '@/lib/panel/panelGridFields'
import type { BuiltPanelScene } from '@/lib/panel/panelScene'
import { getLibraryDropWidthCols } from './hierarchyPanelSceneQueries'

import type {
  Project,
  HierarchySurface,
  HierarchyDragPreview,
  PanelOption,
} from './hierarchyPanelCanvasModel'

import { placeElectricalSymbol } from '@/handlers/eendraad/placeElectricalSymbol'

import { findRemountableCircuitModule } from '@/lib/panel/circuitModuleMounting'

import { useCallback } from 'react'

import {
  CELL_W,
  CELL_H,
  ROW_GAP,
  ROW_STRIDE,
  getTerminalStripTopOffset,
  snapToGrid,
} from '@/lib/panel/panelGridLayout'

import { findPanelLibraryDropSlot } from '@/lib/panel/panelLibraryDropSlot'
import { getPanelSceneSurfaceGrid } from '@/lib/panel/panelScene'

import { resolveTerminalStripModule } from '@/lib/eendraad/projectElectricalDomain'
import { PROTECTION_SYMBOL_IDS } from '@/lib/protectionKind'
import { isCircuitModuleLibrarySymbol, resolvePanelLibraryDrop } from '@/lib/panel/panelLibraryDrop'
import type { PanelGridModuleRef } from '@/types/schema'

import type { CanvasDropMeta, Point } from '@/types/ui'

import type { SymbolMetadata } from '@/lib/symbols'

import { clamp } from '@/lib/geometry'

import { isAuxiliaryMountableSupplyDevice } from '@/lib/panel/auxiliarySupplyEnclosures'

import { isModularSocketLibraryId } from '@/lib/socket/modularSocket'
import type { Dispatch, SetStateAction } from 'react'
import { PANEL_SCENE_FRAME_MARGIN as PANEL_FRAME_MARGIN } from '@/lib/panel/panelScene'

interface HierarchyLibraryDropOptions {
  currentProject: Project | null
  panelOptions: PanelOption[]
  scene: BuiltPanelScene | null
  setDragPreview: Dispatch<SetStateAction<HierarchyDragPreview | null>>
  /** The single-board view's own drop handlers; both are unset while every board is shown. */
  focusedBoard?: {
    onDrop?: (position: Point, symbolData: unknown, meta?: CanvasDropMeta) => void
    onDragOver?: (position: Point, symbolData: unknown | null) => void
  }
}

export function useHierarchyLibraryDrop({
  currentProject,
  panelOptions,
  scene,
  setDragPreview,
  focusedBoard,
}: HierarchyLibraryDropOptions) {
  const detectHierarchyPanelTarget = useCallback(
    (position: Point) => {
      if (!scene) return null
      for (const surface of scene.surfaces) {
        if (surface.kind !== 'panel' || !surface.panel) continue
        const titleHitHeight = 36
        const frameLeft = surface.x - 10
        const frameRight = surface.x + surface.width + 10
        const frameTop = surface.y + surface.mainPanelY - 10
        const frameBottom = surface.y + surface.mainPanelY + surface.panelFrameHeight + 10
        if (
          position.x >= frameLeft &&
          position.x <= frameRight &&
          position.y >= frameTop &&
          position.y <= frameBottom
        ) {
          return surface
        }
        const titleTop = surface.y + surface.mainPanelY
        if (
          position.x >= frameLeft &&
          position.x <= frameRight &&
          position.y >= titleTop &&
          position.y <= titleTop + titleHitHeight
        ) {
          return surface
        }
      }
      return null
    },
    [scene]
  )

  const detectHierarchyLibraryDropHover = useCallback(
    (position: Point) => {
      if (!scene) return null
      const panelTarget = detectHierarchyPanelTarget(position)
      if (panelTarget) return panelTarget
      for (const surface of scene.surfaces) {
        if (surface.kind === 'panel') continue
        if (
          position.x >= surface.x - 10 &&
          position.x <= surface.x + surface.width + 10 &&
          position.y >= surface.y - 10 &&
          position.y <= surface.y + surface.height + 10
        ) {
          return surface
        }
      }
      return null
    },
    [detectHierarchyPanelTarget, scene]
  )

  const detectHierarchyModuleDropTarget = useCallback(
    (position: Point, ref: PanelGridModuleRef) => {
      if (!scene || !currentProject) return null
      const stripModule = resolveTerminalStripModule(currentProject, ref)
      // Relays, meters and domotica modules move between panels and virtual enclosures
      // like terminal strips do: the physical placement changes, the circuit does not.
      const isCircuitModule =
        stripModule == null && findRemountableCircuitModule(currentProject, ref) != null
      const isTerminalStrip = stripModule != null || isCircuitModule
      // Endpoint-form strips can move between panels but have no auxiliary mounting.
      const isEndpointStrip = stripModule?.form === 'endpoint'
      const trunkRefId = ref.kind === 'trunkDevice' ? ref.id : ''
      if (!isTerminalStrip && !(ref.kind === 'trunkDevice' && ref.scope === 'supply')) return null
      if (!isTerminalStrip && !isAuxiliaryMountableSupplyDevice(currentProject, trunkRefId))
        return null

      for (const surface of scene.surfaces) {
        if (surface.kind === 'auxiliary' && surface.enclosure) {
          const inside =
            position.x >= surface.x - 10 &&
            position.x <= surface.x + surface.width + 10 &&
            position.y >= surface.y - 10 &&
            position.y <= surface.y + surface.height + 10
          if (!inside) continue
          if (isEndpointStrip) continue
          const ownerPanelId = surface.enclosure.ownerPanelId
          // An enclosure whose owner board is gone or not in view still accepts modules.
          const ownerPanel =
            (ownerPanelId
              ? panelOptions.find((option) => option.panel.id === ownerPanelId)?.panel
              : undefined) ??
            panelOptions.find((option) => option.isRoot && option.panel.isMain)?.panel ??
            panelOptions[0]?.panel
          if (
            !ownerPanel ||
            (!isTerminalStrip && !isAuxiliaryMountableSupplyDevice(currentProject, trunkRefId))
          )
            return null
          return { surface, panel: ownerPanel, area: 'auxiliary' as const }
        }
        if (surface.kind === 'shared_supply') {
          if (isTerminalStrip) continue
          const frameLeft = surface.x
          const frameRight = surface.x + surface.width
          const frameTop = surface.y
          const frameBottom = surface.y + surface.height
          if (
            position.x >= frameLeft &&
            position.x <= frameRight &&
            position.y >= frameTop &&
            position.y <= frameBottom
          ) {
            const rootPanel = panelOptions.find(
              (option) => option.isRoot && option.panel.isMain
            )?.panel
            if (!rootPanel) return null
            return { surface, panel: rootPanel, area: 'supply' as const }
          }
          continue
        }

        if (surface.kind !== 'panel' || !surface.panel) continue
        const frameLeft = surface.x - 10
        const frameRight = surface.x + surface.width + 10
        const mainTop = surface.y + surface.mainPanelY - 10
        const mainBottom = surface.y + surface.mainPanelY + surface.panelFrameHeight + 10
        if (
          position.x >= frameLeft &&
          position.x <= frameRight &&
          position.y >= mainTop &&
          position.y <= mainBottom
        ) {
          return { surface, panel: surface.panel, area: 'main' as const }
        }

        const supplyTop = surface.y + surface.supplyPanelY - 10
        const supplyBottom = surface.y + surface.supplyPanelY + surface.supplyFrameHeight + 10
        if (
          surface.supplyPanelVisible &&
          position.x >= frameLeft &&
          position.x <= frameRight &&
          position.y >= supplyTop &&
          position.y <= supplyBottom
        ) {
          if (isTerminalStrip) return null
          return { surface, panel: surface.panel, area: 'supply' as const }
        }
      }
      return null
    },
    [currentProject, panelOptions, scene]
  )

  /**
   * Where a library symbol dropped at `position` lands on `surface`: the pointer's cell when
   * it is free, otherwise the nearest free cells beside the module under the pointer. A
   * protection dropped on an existing protection is fed from it (the feeder).
   */
  const resolveHierarchyLibraryDrop = useCallback(
    (position: Point, symbol: SymbolMetadata, surface: HierarchySurface) => {
      if (!currentProject) return null
      const gridTop =
        surface.y +
        (surface.kind === 'panel' ? surface.mainPanelY : 0) +
        PANEL_FRAME_MARGIN +
        getTerminalStripTopOffset(getPanelSceneSurfaceGrid(surface))
      const gridLeft = surface.x + PANEL_FRAME_MARGIN
      const localX = position.x - gridLeft
      const localY = position.y - gridTop
      const widthCols = getLibraryDropWidthCols(symbol, currentProject)
      const requestedCol = snapPanelGridColToFields(
        surface.panel?.gridView,
        Math.max(
          0,
          Math.min(
            surface.cols - widthCols,
            Math.round(localX / CELL_W) - Math.floor(widthCols / 2)
          )
        ),
        widthCols
      )
      const requestedRow = clamp(snapToGrid(localX, localY + CELL_H / 2).row, 0, surface.rows - 1)

      const gridPlacements = surface.placements.filter(
        (placement) => !placement.inSupplyPanel && !placement.isOverflow
      )
      const hit = gridPlacements.find(
        (placement) =>
          position.x >= surface.x + placement.x &&
          position.x <= surface.x + placement.x + placement.width &&
          position.y >= surface.y + placement.y &&
          position.y <= surface.y + placement.y + placement.height
      )
      const slot = findPanelLibraryDropSlot({
        occupied: gridPlacements.map((placement) => ({
          row: placement.row,
          col: placement.col,
          widthCols: placement.width / CELL_W,
        })),
        rows: surface.rows,
        cols: surface.cols,
        widthCols,
        requested: { row: requestedRow, col: requestedCol },
        anchor: hit ? { row: hit.row, col: hit.col, widthCols: hit.width / CELL_W } : null,
      })

      const isProtectionDrop = (PROTECTION_SYMBOL_IDS as readonly string[]).includes(symbol.id)
      // A device may also be dropped on a breaker that is drawn outside the grid.
      const pointed = isProtectionDrop
        ? hit
        : surface.placements.find(
            (placement) =>
              placement.ref.kind === 'protection' &&
              position.x >= surface.x + placement.x &&
              position.x <= surface.x + placement.x + placement.width &&
              position.y >= surface.y + placement.y &&
              position.y <= surface.y + placement.y + placement.height
          )
      const hitProtectionId = pointed?.ref.kind === 'protection' ? pointed.ref.id : undefined
      const feederProtection =
        isProtectionDrop && hitProtectionId
          ? surface.panel?.protections.find(
              (protection) =>
                protection.id === hitProtectionId && (protection.circuits?.length ?? 0) > 0
            )
          : undefined

      const ghost = slot
        ? {
            x: gridLeft + slot.col * CELL_W,
            y: gridTop + slot.row * ROW_STRIDE,
            width: widthCols * CELL_W,
            height: CELL_H,
          }
        : null
      let feedWirePoints: number[] | undefined
      if (ghost && hit && feederProtection) {
        const originCx = surface.x + hit.x + hit.width / 2
        const originTop = surface.y + hit.y
        const originBottom = originTop + hit.height
        const targetCx = ghost.x + ghost.width / 2
        const below = ghost.y > originBottom
        const gapY = below ? originBottom + ROW_GAP / 2 : originTop - ROW_GAP / 2
        feedWirePoints = [
          originCx,
          below ? originBottom : originTop,
          originCx,
          gapY,
          targetCx,
          gapY,
          targetCx,
          ghost.y,
        ]
      }

      return {
        slot,
        ghost,
        widthCols,
        requestedRow,
        requestedCol,
        gridTop,
        hitProtectionId,
        feedWirePoints,
      }
    },
    [currentProject]
  )

  /** What dropping here does; null when nothing would be placed. Shared by hover and drop. */
  const resolveHierarchyLibraryIntent = useCallback(
    (
      symbol: SymbolMetadata,
      surface: HierarchySurface,
      resolved: { slot: { row: number; col: number } | null; hitProtectionId?: string }
    ) => {
      if (!currentProject || surface.kind !== 'panel' || !surface.panel || !resolved.slot)
        return null
      return resolvePanelLibraryDrop(currentProject, {
        panel: surface.panel,
        symbolId: symbol.id,
        searchPreset: symbol.searchPreset,
        hitProtectionId: resolved.hitProtectionId,
        ...resolved.slot,
      })
    },
    [currentProject]
  )

  /**
   * The single-board view places its own symbols, except the modules that join a circuit: those
   * land the same way in both views. Over the supply it still adds a transformer to the supply.
   */
  const isFocusedBoardDrop = useCallback(
    (position: Point, symbolData: unknown) => {
      const symbolId = (symbolData as SymbolMetadata | null)?.id
      if (!symbolId || !isCircuitModuleLibrarySymbol(symbolId)) return true
      return (scene?.surfaces ?? []).some((surface) => {
        const isBoard = surface.kind === 'panel'
        if (isBoard && !surface.supplyPanelVisible) return false
        const top = isBoard ? surface.y + surface.supplyPanelY : surface.y
        const height = isBoard ? surface.supplyFrameHeight : surface.height
        return (
          position.x >= surface.x &&
          position.x <= surface.x + surface.width &&
          position.y >= top &&
          position.y <= top + height
        )
      })
    },
    [scene]
  )

  const handleHierarchyDragOver = useCallback(
    (position: Point, symbolData: unknown | null) => {
      if (focusedBoard?.onDragOver) {
        const isFocused = isFocusedBoardDrop(position, symbolData)
        focusedBoard.onDragOver(position, isFocused ? symbolData : null)
        if (isFocused) {
          setDragPreview(null)
          return
        }
      }
      if (!scene || !currentProject || !symbolData || typeof symbolData !== 'object') {
        setDragPreview(null)
        return
      }
      const symbol = symbolData as SymbolMetadata
      const hoverSurface = isModularSocketLibraryId(symbol.id)
        ? detectHierarchyLibraryDropHover(position)
        : detectHierarchyPanelTarget(position)
      if (!hoverSurface) {
        setDragPreview(null)
        return
      }

      const resolved = resolveHierarchyLibraryDrop(position, symbol, hoverSurface)
      if (!resolved) {
        setDragPreview(null)
        return
      }
      const invalid = !resolveHierarchyLibraryIntent(symbol, hoverSurface, resolved)

      setDragPreview({
        surfaceId: hoverSurface.id,
        panelId: hoverSurface.panel?.id,
        ...(resolved.ghost ?? {
          x: hoverSurface.x + PANEL_FRAME_MARGIN + resolved.requestedCol * CELL_W,
          y: resolved.gridTop + resolved.requestedRow * ROW_STRIDE,
          width: resolved.widthCols * CELL_W,
          height: CELL_H,
        }),
        invalid,
        feedWirePoints: invalid ? undefined : resolved.feedWirePoints,
      })
    },
    [currentProject, detectHierarchyLibraryDropHover, detectHierarchyPanelTarget, focusedBoard, isFocusedBoardDrop, resolveHierarchyLibraryDrop, resolveHierarchyLibraryIntent, scene, setDragPreview]
  )

  const handleHierarchyDrop = useCallback(
    (position: Point, symbolData: unknown | null, meta?: CanvasDropMeta) => {
      setDragPreview(null)
      if (focusedBoard?.onDrop && isFocusedBoardDrop(position, symbolData)) {
        focusedBoard.onDrop(position, symbolData, meta)
        return
      }
      if (!currentProject || !symbolData || typeof symbolData !== 'object') return
      const symbol = symbolData as SymbolMetadata
      const surface = isModularSocketLibraryId(symbol.id)
        ? detectHierarchyLibraryDropHover(position)
        : detectHierarchyPanelTarget(position)
      if (!surface) return
      const resolved = resolveHierarchyLibraryDrop(position, symbol, surface)
      if (!resolved) return
      const intent = resolveHierarchyLibraryIntent(symbol, surface, resolved)
      if (intent) placeElectricalSymbol(intent)
    },
    [currentProject, detectHierarchyLibraryDropHover, detectHierarchyPanelTarget, focusedBoard, isFocusedBoardDrop, resolveHierarchyLibraryDrop, resolveHierarchyLibraryIntent, setDragPreview]
  )

  return { detectHierarchyModuleDropTarget, handleHierarchyDragOver, handleHierarchyDrop }
}
