/**
 * Situation-plan pages of one floor when large plans are split: one overview of the whole floor
 * with every building outlined and the pages of its boards listed, followed by the pages of each
 * building in turn (one per board, or one with all boards when boards are combined).
 */

import i18n from '@/i18n'
import { createPreparedExportPage, createSingleSceneExportPage, type PreparedExportPage } from './preparedExportPage'
import { prepareSitplanScene } from './sceneProviders/sitplanSceneProvider'
import {
  applyFloorPagePlacement,
  createSitplanOverviewPage,
  createSitplanSheetPage,
  planFloorSheets,
} from './sceneProviders/sitplanSheetScenes'
import { buildSitplanExportTargets, getSitplanFloorPanelPoints } from './sitplanExportPlan'
import { planSheetPages } from './sitplanSheets/sheetPagePlan'
import type { ExportContext, ExportOptions, ExportPageChrome, PlannedExportPage } from './types'

const GROUP_KEY = 'sitplanGroup'
const SHEET_KEY = 'sitplanSheet'

/** One page entry per floor when large plans are split; its detail pages are added once the floor is planned. */
export function buildSitplanFloorGroupPages(
  project: ExportContext['project'],
  options: ExportOptions,
  floorTitle: (floorId: string) => string | null,
): PlannedExportPage[] {
  const seen = new Set<string>()
  const pages: PlannedExportPage[] = []
  for (const target of buildSitplanExportTargets(project, options.mergePlanPages)) {
    if (seen.has(target.floorId)) continue
    seen.add(target.floorId)
    const title = floorTitle(target.floorId)
    pages.push(sitplanPage(`sitplan-${target.floorId}`, target.floorId, { [GROUP_KEY]: '1', ...(title ? { exportTitle: title } : {}) }))
  }
  return pages
}

function sitplanPage(id: string, floorId: string, metadata: Record<string, string>, panelId?: string): PlannedExportPage {
  return {
    id,
    scene: {
      id,
      kind: 'sitplan',
      metadata: { floorId, ...(panelId ? { panelId } : {}), ...metadata },
    },
    pageSize: 'A4',
    orientation: 'portrait',
  }
}

export const isSitplanFloorGroupPage = (page: PlannedExportPage) => page.scene.metadata?.[GROUP_KEY] === '1'
export const isSitplanSheetPage = (page: PlannedExportPage) => page.scene.metadata?.[SHEET_KEY] != null

/** Prepares the floor overview and queues the detail pages behind it; falls back to the usual pages. */
export async function prepareSitplanFloorGroup(
  page: PlannedExportPage,
  options: ExportOptions,
  context: ExportContext,
  firstPageNumber: number,
): Promise<PreparedExportPage> {
  const floorId = page.scene.metadata?.floorId ?? page.scene.id.replace('sitplan-', '')
  const floorTitle = page.scene.metadata?.exportTitle ?? ''
  const scene = await prepareSitplanScene(floorId, options, null)
  scene.metadata = { ...(scene.metadata ?? {}), ...page.scene.metadata, ...(floorTitle ? { exportTitle: floorTitle } : {}) }
  delete scene.metadata[GROUP_KEY]

  const plan = planFloorSheets(scene, floorId, context.pageChrome)
  const legacy = buildSitplanExportTargets(context.project, options.mergePlanPages).filter((target) => target.floorId === floorId)
  if (!plan) {
    if (legacy.length <= 1) {
      applyFloorPagePlacement(scene, floorId, context.pageChrome)
      return createSingleSceneExportPage(scene)
    }
    // Several boards on a floor that fits one page: one page per board, as before.
    scene.rootNode.destroy()
    return {
      ...createPreparedExportPage(0, () => { throw new Error('No scene') }, () => undefined),
      followUpPages: legacy.map((target) => sitplanPage(target.id, target.floorId, target.title ? { exportTitle: target.title } : {}, target.panelId ?? undefined)),
    }
  }

  const { panels, points } = getSitplanFloorPanelPoints(context.project, floorId)
  const { entries } = planSheetPages({
    sheets: plan.sheets.map((sheet) => ({ number: sheet.number, rect: sheet.rect })),
    panels,
    points,
    mergePanels: options.mergePlanPages === true,
    firstPageNumber,
  })
  const buildingLabel = (number: number) => i18n.t('export.sitplanBuilding', 'Building {{n}}', { n: number })
  const pageLabel = (name: string, pageNumber: number) =>
    name
      ? i18n.t('export.sitplanSheetPage', '{{sheet}} → p. {{page}}', { sheet: name, page: pageNumber })
      : i18n.t('export.sitplanPageOnly', 'p. {{page}}', { page: pageNumber })
  const labels = plan.sheets.map((sheet) => ({
    title: buildingLabel(sheet.number),
    lines: entries
      .filter((entry) => entry.sheetNumber === sheet.number)
      .map((entry) => pageLabel(entry.panelName ?? '', entry.pageNumber)),
  }))

  const followUpPages = entries.map((entry) => {
    const sheet = plan.sheets.find((candidate) => candidate.number === entry.sheetNumber)!
    // Two lines so it is clear what is what: floor and building, then the board (labelled).
    const heading = [floorTitle, buildingLabel(entry.sheetNumber)].filter(Boolean).join(' – ')
    const title = entry.panelName
      ? `${heading}\n${i18n.t('export.sitplanPanelLine', 'Panel: {{name}}', { name: entry.panelName })}`
      : heading
    return sitplanPage(
      `sitplan-${floorId}-b${entry.sheetNumber}-${entry.panelId ?? 'all'}`,
      floorId,
      {
        [SHEET_KEY]: JSON.stringify({ rect: sheet.rect, margin: plan.margin, pageMarginMm: plan.pageMarginMm, infoBlockScale: plan.infoBlockScale }),
        exportTitle: title,
      },
      entry.panelId ?? undefined,
    )
  })
  return { ...createSitplanOverviewPage(scene, plan.sheets, labels, context.pageChrome?.paperSize), followUpPages }
}

/** One detail page of a split floor. */
export async function prepareSitplanSheetPage(page: PlannedExportPage, options: ExportOptions, chrome?: ExportPageChrome): Promise<PreparedExportPage> {
  const floorId = page.scene.metadata?.floorId ?? ''
  const panelId = page.scene.metadata?.panelId ?? null
  const { rect, margin, pageMarginMm, infoBlockScale } = JSON.parse(page.scene.metadata?.[SHEET_KEY] ?? '{}') as {
    rect: { x: number; y: number; width: number; height: number }
    margin: number
    pageMarginMm?: number
    infoBlockScale?: number
  }
  const scene = await prepareSitplanScene(floorId, options, panelId)
  return createSitplanSheetPage(scene, rect, margin, page.scene.metadata?.exportTitle ?? '', pageMarginMm, chrome, infoBlockScale)
}
