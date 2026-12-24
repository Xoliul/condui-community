import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import {
  selectProjectAuxiliaryElectricalEnclosures,
  selectProjectElectricalInstallation,
  selectProjectElectricalPanels,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import { orderPanelsByNumber, panelNumberRankById } from '@/lib/panel/panelNumberOrder'
import { isBoardPanel } from '@/lib/supplyTaps/virtualPanel'
import type { Panel } from '@/types/schema'
import { getVisibleAuxiliaryEnclosureModules } from '@/lib/panel/panelScene'
import { getSharedSupplyFrameDevices, isSharedSupplyFrameVisible, SHARED_SUPPLY_FRAME_ID } from '@/lib/panel/sharedSupplyFrame'
import type { PanelSceneExportMode } from './sceneProviders/panelSceneProvider'

export interface PanelExportTarget {
  id: string
  mode: PanelSceneExportMode
  orientation: 'portrait' | 'landscape'
}

function collectAllPanels(panels: Panel[]): Panel[] {
  return panels.flatMap((panel) =>
    isBoardPanel(panel) ? [panel, ...collectAllPanels(panel.subPanels)] : []
  )
}

export function countElectricalPanels(panels: Panel[]): number {
  return collectAllPanels(panels).length
}

function countMainPanels(panels: Panel[]): number {
  return panels.reduce(
    (count, panel) => count + (panel.isMain ? 1 : 0) + countMainPanels(panel.subPanels),
    0
  )
}

/** Supply frames first, then one-wire pages in board-number order (see `panelNumberOrder`). */
export function orderEendraadLayoutsForExport(
  layouts: BottomUpPanelLayout[],
  project?: ProjectWithOptionalV2Electrical
): BottomUpPanelLayout[] {
  const rankById = project
    ? panelNumberRankById(
        selectProjectElectricalPanels(project),
        selectProjectElectricalInstallation(project)
      )
    : new Map<string, number>()
  const rank = (layout: BottomUpPanelLayout) =>
    rankById.get(layout.ownerPanelId ?? layout.panel.id) ?? Number.MAX_SAFE_INTEGER
  return [...layouts].sort(
    (left, right) =>
      Number(right.frameRole === 'supply') - Number(left.frameRole === 'supply') ||
      rank(left) - rank(right)
  )
}

export function buildPanelExportTargets(
  project: ProjectWithOptionalV2Electrical
): PanelExportTarget[] {
  const panelRoots = selectProjectElectricalPanels(project)
  const panels = orderPanelsByNumber(
    panelRoots,
    selectProjectElectricalInstallation(project)
  ).filter(isBoardPanel)
  const auxiliaryEnclosures = selectProjectAuxiliaryElectricalEnclosures(project).filter(
    (enclosure) => enclosure.hidden !== true
  )
  const nonEmptyAuxiliaryEnclosures = auxiliaryEnclosures.filter(
    (enclosure) => getVisibleAuxiliaryEnclosureModules(project, enclosure).length > 0
  )
  const hasSharedSupplySurfaceContent = getSharedSupplyFrameDevices(project).length > 0
  const hasMultipleMainPanels = countMainPanels(panelRoots) > 1
  const targets: PanelExportTarget[] = []

  const hierarchySurfaceCount =
    panels.length + auxiliaryEnclosures.length + (hasSharedSupplySurfaceContent ? 1 : 0)
  if (hierarchySurfaceCount > 3) {
    targets.push({ id: 'panel-overview', mode: { kind: 'overview' }, orientation: 'landscape' })
  }
  if (hasSharedSupplySurfaceContent || (hasMultipleMainPanels && isSharedSupplyFrameVisible(project))) {
    targets.push({
      id: 'panel-shared-supply',
      mode: { kind: 'hierarchy-surface', surfaceId: SHARED_SUPPLY_FRAME_ID },
      orientation: 'portrait',
    })
  }
  for (const panel of panels) {
    targets.push({
      id: `panel-${panel.id}`,
      // Always crop to this board's own surface. The focused 'panel' view also
      // contains the shared supply and associated enclosures, which would
      // shrink the board to share its page with them.
      mode: { kind: 'hierarchy-surface', surfaceId: panel.id },
      orientation: 'portrait',
    })
  }
  for (const enclosure of nonEmptyAuxiliaryEnclosures) {
    targets.push({
      id: `panel-${enclosure.id}`,
      mode: { kind: 'hierarchy-surface', surfaceId: enclosure.id },
      orientation: 'portrait',
    })
  }

  return targets
}
