/** The feed organization is one choice per supply: every main board on it follows. */
import {
  getProjectElectricalPanels,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import {
  applyPanelBusFeedBoundary,
  findPanelSupplyAssembly,
  getPanelFeedOrganization,
  setPanelFeedOrganizationInProject,
  type PanelFeedOrganization,
} from './panelFeedOrganization'
import { findPanelById } from './panelTree'

/** `panelId` first, then the other main boards hanging on the same supply assembly. */
export function listSupplyBoardIds(
  project: ProjectWithOptionalV2Electrical,
  panelId: string
): string[] {
  const assemblyId = findPanelSupplyAssembly(project, panelId)?.id
  const others = assemblyId
    ? getProjectElectricalPanels(project).filter(
        (panel) =>
          panel.id !== panelId &&
          panel.isMain !== false &&
          findPanelSupplyAssembly(project, panel.id)?.id === assemblyId
      )
    : []
  return [panelId, ...others.map((panel) => panel.id)]
}

export function hasSupplyFeedOrganization(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  organization: PanelFeedOrganization
): boolean {
  const panels = getProjectElectricalPanels(project)
  return listSupplyBoardIds(project, panelId).every((id) => {
    const panel = findPanelById(panels, id)
    return Boolean(panel) && getPanelFeedOrganization(project, panel!) === organization
  })
}

/**
 * Applies the organization to every main board on the panel's supply. A split puts boards that were
 * not split yet on the grid with all their items; split boards keep their feeds. Returns the changed
 * board ids, or null when a board refused, leaving the draft for the caller to discard.
 */
export function setSupplyFeedOrganizationInProject(
  project: ProjectWithOptionalV2Electrical,
  panelId: string,
  organization: PanelFeedOrganization
): string[] | null {
  const panelOf = (id: string) => findPanelById(getProjectElectricalPanels(project), id)!
  // Listed before changing anything: dropping a split removes handoffs.
  const boardIds = listSupplyBoardIds(project, panelId)
  const changed: string[] = []
  for (const id of boardIds) {
    const current = getPanelFeedOrganization(project, panelOf(id))
    if (current === organization) continue
    if (!setPanelFeedOrganizationInProject(project, id, organization)) return null
    changed.push(id)
    // Behind a changeover a split starts on backup; only the board it was chosen on does that.
    if (id !== panelId && current === 'single' && organization !== 'single') {
      applyPanelBusFeedBoundary(panelOf(id), 'grid', 0, 'board')
    }
  }
  return changed
}
