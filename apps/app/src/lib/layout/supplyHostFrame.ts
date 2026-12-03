/**
 * Which one-wire frame draws a main board's supply: a detached supply frame, or the board's own
 * frame when the board has nothing on its bus. Both are laid out from the same diagram panel and
 * carry `drawsSupplyAssembly`. Every supply feature keys on that flag, never on `frameRole`,
 * which only says where the drawing stands.
 */
import {
  isPanelBehindSharedSupplyTransformer,
  isPanelSupplyFrameDetached,
  panelHasSupplyAssembly,
  getSupplyAssemblyPanelRole,
} from './supplyFrameDetachment'
import { addSupplyTapsToDiagramPanel } from './supplyTapLayout'
import { clonePanelForDiagramRole } from './clonePanelForDiagramRole'
import type { BottomUpPanelLayoutOptions } from './bottomUpPanelLayoutInput'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import type { Installation, Panel } from '@/types/schema'

/** What a board's own frame is laid out from, and how it treats the supply. */
export function getBoardFrameSupply(
  project: ProjectWithOptionalV2Electrical,
  installation: Installation,
  rootPanels: Panel[],
  panel: Panel,
  isSubPanel: boolean
): {
  detached: boolean
  diagramPanel: Panel
  options: BottomUpPanelLayoutOptions
} {
  const linked =
    !isSubPanel &&
    getSupplyAssemblyPanelRole(project, installation, rootPanels, panel.id).linked
  const detached = !isSubPanel && isPanelSupplyFrameDetached(project, panel.id)
  // A root panel that is only a load handoff of an existing assembly still
  // needs its own short, selectable panel frame. It must not render the
  // source-side feed rail or earthing, and it must not create a duplicate
  // detached supply frame of its own.
  const panelOnly = !isSubPanel && rootPanels.length > 1 && linked && !detached
  if (detached || panelOnly) {
    return {
      detached,
      diagramPanel: detached ? clonePanelForDiagramRole(panel, 'panel') : panel,
      options: {
        includeSupplyTopology: false,
        includeGroundDevices: false,
        diagramId: panel.id,
        ownerPanelId: panel.id,
        frameRole: 'panel',
        supplyEndpointKind: 'continuation',
        // Behind the shared transformer an empty board still meets its feed wire.
        ...(detached && isPanelBehindSharedSupplyTransformer(project, panel.id)
          ? { continuationRail: true }
          : {}),
      },
    }
  }
  if (isSubPanel || !panelHasSupplyAssembly(project, panel.id)) {
    return { detached, diagramPanel: panel, options: {} }
  }
  return {
    detached,
    diagramPanel: addSupplyTapsToDiagramPanel(panel, panel),
    options: { drawsSupplyAssembly: true },
  }
}
