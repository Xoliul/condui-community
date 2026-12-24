import { createElement } from 'react'
import i18n from '@/i18n'
import { FindPanelDialog } from '@/components/commands/FindPanelDialog'
import { useDialogStore } from '@/stores/dialogStore'
import { useProjectStore } from '@/stores/projectStore'
import { useUIStore } from '@/stores/uiStore'
import { focusSelectionOnCanvas } from '@/lib/ui/focusSelectionOnCanvas'
import {
  findEndpointById,
  findPanelContainingCircuit,
} from '@/lib/eendraad/projectElectricalDomain'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { panelGridModuleRefKey } from '@/lib/panel/panelGridLayout'
import { openPanelHiddenModulesDialog } from '@/components/canvas/panel/openPanelHiddenModulesDialog'
import {
  findPanels,
  type EndpointSearchResult,
  type FindPanelAndEndpointResult,
} from '@/lib/panel/findPanels'
import type { CommandContext } from '@/lib/commands/ui/types'
import { isSessionHiddenCanvasType } from '@/lib/viewport/sessionHiddenCanvasTypes'
import type { CanvasType } from '@/types/ui'

export function focusFoundPanel(panelId: string, canvas: CanvasType, ctx: CommandContext): boolean {
  const project = useProjectStore.getState().currentProject
  const result = project && findPanels(project, '').find((panel) => panel.id === panelId)
  if (!result || isSessionHiddenCanvasType(canvas)) return false
  const windowUI = ctx.viewport?.ui ?? useUIStore
  const state = windowUI.getState()
  const preferredIndex = ctx.pointerPanelIndex ?? ctx.targetPanelIndex ?? 0
  const existingIndex = state.viewportLayout.panels.findIndex((panel) => panel.canvas === canvas)
  const index =
    state.viewportLayout.panels[preferredIndex]?.canvas === canvas
      ? preferredIndex
      : existingIndex >= 0
        ? existingIndex
        : preferredIndex
  const ui = ctx.viewport?.getPanelUI(index) ?? windowUI
  const placement =
    result.placements.find((entry) => entry.floorId === ui.getState().activeFloorId) ??
    result.placements[0]
  if (canvas === 'plan' && !placement) return false
  if (state.viewportLayout.panels[index]?.canvas !== canvas) state.setPanelCanvas(index, canvas)
  ui.getState().setActivePanelId(panelId)
  if (canvas === 'panel' && ui.getState().panelCanvasMode.kind === 'panel') {
    ui.getState().setPanelCanvasMode({ kind: 'panel', panelId })
  }
  const selection =
    canvas === 'plan' && placement
      ? { type: 'placement' as const, ids: [placement.id] }
      : { type: 'panel' as const, ids: [panelId] }
  if (canvas === 'plan' && placement) {
    ui.getState().setActiveFloor(placement.floorId)
    ui.getState().setSitplanPanelFilterId(null)
  }
  ui.getState().setSelection(selection)
  useDialogStore.getState().closeDialog()
  focusSelectionOnCanvas(
    selection,
    { preferredCanvas: canvas },
    {
      getState: ui.getState,
      getWindow: ctx.viewport?.getOwnerWindow ?? (() => window),
    }
  )
  return true
}

export function focusFoundEndpoint(
  result: EndpointSearchResult,
  requestedCanvas: CanvasType,
  ctx: CommandContext
): boolean {
  const project = useProjectStore.getState().currentProject
  if (!project) return false

  const roots = getProjectElectricalPanels(project)
  const matches = result.endpointIds.flatMap((endpointId) => {
    for (const root of roots) {
      const found = findEndpointById(root, endpointId)
      if (!found) continue
      const panel = findPanelContainingCircuit(root, found.circuit.id)
      if (panel) return [{ endpoint: found.endpoint, panel }]
    }
    return []
  })
  if (matches.length === 0) return false

  const placementsById = new Map(
    matches
      .flatMap(({ endpoint }) => endpoint.placements ?? [])
      .map((placement) => [placement.id, placement])
  )
  const placements = [...placementsById.values()]
  const canvas = requestedCanvas === 'panel' && !isSessionHiddenCanvasType('panel')
    ? 'panel'
    : requestedCanvas === 'plan' && placements.length > 0 && !isSessionHiddenCanvasType('plan')
      ? 'plan'
      : 'eendraad'

  const windowUI = ctx.viewport?.ui ?? useUIStore
  const state = windowUI.getState()
  const preferredIndex = ctx.pointerPanelIndex ?? ctx.targetPanelIndex ?? 0
  const existingIndex = state.viewportLayout.panels.findIndex((panel) => panel.canvas === canvas)
  const index =
    state.viewportLayout.panels[preferredIndex]?.canvas === canvas
      ? preferredIndex
      : existingIndex >= 0
        ? existingIndex
        : preferredIndex
  const ui = ctx.viewport?.getPanelUI(index) ?? windowUI
  const panelId = matches[0]!.panel.id

  let selection: { type: 'endpoint' | 'placement'; ids: string[] }
  if (canvas === 'plan') {
    const activeFloorId = ui.getState().activeFloorId
    const activeFloorPlacements = placements.filter(
      (placement) => placement.floorId === activeFloorId
    )
    const floorId = activeFloorPlacements[0]?.floorId ?? placements[0]!.floorId
    const targetPlacements = placements.filter((placement) => placement.floorId === floorId)
    ui.getState().setActiveFloor(floorId)
    ui.getState().setSitplanPanelFilterId(null)
    selection = { type: 'placement', ids: targetPlacements.map((placement) => placement.id) }
  } else {
    selection = { type: 'endpoint', ids: matches.map(({ endpoint }) => endpoint.id) }
  }

  if (state.viewportLayout.panels[index]?.canvas !== canvas) state.setPanelCanvas(index, canvas)
  ui.getState().setActivePanelId(panelId)
  if (canvas === 'panel') {
    ui.getState().setPanelCanvasMode({ kind: 'panel', panelId })
  }
  ui.getState().setSelection(selection)
  useDialogStore.getState().closeDialog()
  focusSelectionOnCanvas(
    selection,
    { preferredCanvas: canvas },
    {
      getState: ui.getState,
      getWindow: ctx.viewport?.getOwnerWindow ?? (() => window),
    }
  )
  if (canvas === 'panel') {
    const store = useProjectStore.getState()
    const hiddenModules = matches.flatMap(({ endpoint, panel }) =>
      store.getPanelHiddenModuleRefs(panel.id)
        .filter((ref) => ref.kind === 'domotica' && ref.endpointId === endpoint.id)
        .map((ref) => ({ panelId: panel.id, moduleKey: panelGridModuleRefKey(ref) }))
    )
    if (hiddenModules.length > 0) {
      openPanelHiddenModulesDialog(
        [{ panelId: matches[0]!.panel.id, panelName: matches[0]!.panel.name }],
        i18n.t,
        {
          title: i18n.t('contextMenu.showHidden', 'Show hidden…'),
          initialSelectedModuleRefs: hiddenModules,
        }
      )
    }
  }
  return true
}

export function focusFoundSearchResult(
  result: FindPanelAndEndpointResult,
  canvas: CanvasType,
  ctx: CommandContext
): boolean {
  return result.kind === 'panel'
    ? focusFoundPanel(result.id, canvas, ctx)
    : focusFoundEndpoint(result, canvas, ctx)
}

export function openFindPanel(ctx: CommandContext): void {
  const ui = ctx.viewport?.ui ?? useUIStore
  const index = ctx.pointerPanelIndex ?? ctx.targetPanelIndex ?? 0
  const current = ui.getState().viewportLayout.panels[index]?.canvas
  const canvas = current === 'panel' || current === 'plan' ? current : 'eendraad'
  useDialogStore.getState().openDialog({
    id: 'find-panel',
    type: 'custom',
    title: i18n.t('findPanel.title'),
    size: 'lg',
    content: createElement(FindPanelDialog, {
      canvas,
      onChoose: (result: FindPanelAndEndpointResult, target: CanvasType) =>
        focusFoundSearchResult(result, target, ctx),
    }),
  })
}
