import { getInfoBlockContent } from '@/lib/infoBlockContent'
import { selectProjectWireRuns } from '@/lib/projectV2/wireRuns'
import { describeExportError } from './describeExportError'
import { logger } from '@/lib/logger'
/**
 * Main export pipeline
 * Orchestrates the entire export process
 */

import type {
  ExportOptions,
  ExportResult,
  ExportPage,
  PlannedExportPage,
  ExportScene,
  ExportContext,
  ExportDiagnostic,
  ExportPageReference,
  ExportProjectInstallerOverride,
} from './types'
export type { ExportContext } from './types'
import { ExportError } from './types'
import { getEendraadSceneDiagramId, renderExportSceneSvg } from './renderExportSceneSvg'
import { fitsEendraadOnOnePage, planEendraadSheets } from './eendraadSheetPlan'
import { prepareEendraadSheetPage } from './eendraadSheetPage'
import type { EendraadSheetLayout } from './slicing/eendraadSheetFit'
import {
  buildSitplanFloorGroupPages, isSitplanFloorGroupPage, isSitplanSheetPage,
  prepareSitplanFloorGroup, prepareSitplanSheetPage,
} from './sitplanFloorGroup'
import { missingPlanImageDiagnostics } from './planBackgroundExport'
import {
  composePdfPage,
  composeFullSvgPage,
  composeLimitedRasterPdfPage,
  createPdfDocument,
} from './pdfComposer'
import { preparePanelScene } from './sceneProviders/panelSceneProvider'
import { prepareSitplanScene } from './sceneProviders/sitplanSceneProvider'
import { applyFloorPagePlacement } from './sceneProviders/sitplanSheetScenes'
import { resolveScenePageOrientation } from './sitplanPlacement'
import { prepareEendraadScene } from './sceneProviders/eendraadSceneProvider'
import { calculateEendraadSlices } from './slicing/eendraadSlicing'
import { getEendraadPackingFreeNotes } from './slicing/eendraadFreeNotes'
import { A4_LANDSCAPE, A4_PORTRAIT, getPageDimensions, PAGE_MARGIN, type ExportPaperSize } from './pageSizes'
import { buildInfoBlockSvg } from './infoBlockSvg'
import { prepareSignatureImage } from '@/lib/image/signatureImage'
import { getInfoBlockColumns, getInfoBlockTotalWidth } from '@/lib/infoBlockLayout'
import { resolveInfoBlockLogoForExport } from '@/lib/infoBlockLogoImage'
import { useSettingsStore } from '@/stores/settingsStore'
import { useUIStore } from '@/stores/uiStore'
import { yieldToBrowser } from './yieldToBrowser'
import { getExportFontFamily } from './fontPostProcessor'
import {
  collectEendraadTextOverlays,
  collectEendraadFreeNoteOverlays,
  collectEendraadWireLabelOverlays,
  collectEendraadSecondaryBusReferenceOverlays,
  getTextOverlaysForSlice,
  drawEendraadTextOverlaysOnPdf,
} from './eendraadLabelOverlay'
import { applyNotePlacementsToOverlays } from './eendraadNoteOverlays'
import { addExportFontToPdf } from './pdfFontRegistration'
import { getInstallerProfile, type InstallerProfile } from '@/lib/installerProfile'
import { getInfoBlockBrandForCurrentDomain } from '@/utils/language'
import i18n from '@/i18n'
import { buildPanelCircuitLegendRows, buildPanelLegendSvgs } from './panelLegendSvg'
import { getPanelDiagramTitleLine } from '@/lib/panel/panelDiagramLabels'
import { getEendraadPackingTitle } from './eendraadPackingTitle'
import { buildSitplanExportTargets } from './sitplanExportPlan'
import { exportLog } from './exportLogger'
import { normalizeExportOptions } from './types'
import { queryOneWireNotes } from '@/lib/projectV2/annotations'
import { selectProjectBuildingFloors } from '@/lib/projectV2/buildingFloors'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { shouldRasterizePdf } from '@/lib/editionPdfRenderingPolicy'
import { numberPdfPages } from './numberPdfPages'
import { exportContextForOptions } from './personalDetails'
/* @project-documents-strip-start */
import { isCableRoutesEnabled } from '@/lib/cableRouting/availability'
import { buildCableSchedule } from '@/lib/cableRouting/cableSchedule'
import {
  buildCableScheduleSvgPages,
  getCableSchedulePdfLabels,
} from '@/lib/cableRouting/cableSchedulePdf'
import { estimateCableRoutes } from '@/lib/cableRouting/estimateCableRoutes'
import { isProjectV2 } from '@/lib/projectV2/migration'

import { appendDocumentsToPdf } from '@/lib/documents/appendDocumentsToPdf'

import { buildAddressTable } from '@/lib/controlLink/addressTable'
import { buildAddressTableSvgPages, getAddressTablePdfLabels } from '@/lib/controlLink/addressTablePdf'
import {
  cableScheduleDocument,
  controlAddressesDocument,
  getExportedProjectDocuments,
  getProjectDocuments,
} from '@/lib/documents/projectDocuments'
/* @project-documents-strip-end */
import { getPanelDiagramId, type BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import { buildPanelExportTargets, orderEendraadLayoutsForExport } from './exportPlan'
import {
  createSlicedExportPage, createSingleSceneExportPage, type PreparedExportPage,
} from './preparedExportPage'

function normalizeInstallerProfile(
  profile: InstallerProfile | ExportProjectInstallerOverride
): InstallerProfile {
  return {
    name: profile.name,
    address: profile.address,
    companyNumber: profile.companyNumber ?? '',
    email: profile.email ?? '',
    mobile: profile.mobile ?? '',
    phone: profile.phone ?? '',
    signatureDataUrl: profile.signatureDataUrl,
    logoDataUrl: profile.logoDataUrl,
  }
}

/**
 * Build export plan - list of pages to export
 */
function getPaperSize(options: Pick<ExportOptions, 'paperSize'>): ExportPaperSize {
  return options.paperSize === 'A3' ? 'A3' : 'A4'
}

/** A planned page; a one-wire sheet carries the layout it was planned with. */
type PipelinePage = PlannedExportPage & { eendraadSheet?: EendraadSheetLayout }

function buildExportPlan(options: ExportOptions, context: ExportContext): PipelinePage[] {
  const pages: PipelinePage[] = []
  const { project, eendraadLayout } = context

  if (options.includeEendraad === true && eendraadLayout) {
    // For each panel, we'll calculate slices during scene preparation
    // For now, create placeholder pages - actual slicing happens in prepareSceneForPage.
    // A focused preview shows one board, so it never shares a sheet.
    const items = fitsEendraadOnOnePage(options) && !context.focusedScene
      ? planEendraadSheets(project, eendraadLayout.panels)
      : orderEendraadLayoutsForExport(eendraadLayout.panels, project).map((panelLayout) => ({ kind: 'pages' as const, panelLayout }))
    for (const item of items) {
      if (item.kind === 'sheet') {
        const id = `eendraad-sheet-${getPanelDiagramId(item.sheet.boards[0]!.panelLayout)}`
        pages.push({
          id,
          scene: { id, kind: 'eendraad' },
          pageSize: 'A3',
          orientation: 'landscape',
          eendraadSheet: item.sheet,
        })
        continue
      }
      const diagramId = getPanelDiagramId(item.panelLayout)
      // We'll create one page per panel initially, then slice during preparation
      pages.push({
        id: `eendraad-${diagramId}`,
        scene: {
          id: `eendraad-${diagramId}`,
          kind: 'eendraad',
        },
        pageSize: getPaperSize(options),
        orientation: 'landscape',
      })
    }
  }

  if (options.includeSitplan === true && options.splitLargePlans !== false && !context.focusedScene) {
    // Floors that print too small are split in an overview plus one set of pages per building,
    // which is only known once the floor is prepared; its detail pages are queued then.
    const floorNames = new Map(selectProjectBuildingFloors(project).map((floor) => [floor.id, floor.name?.trim() || null]))
    pages.push(...buildSitplanFloorGroupPages(project, options, (floorId) => floorNames.get(floorId) ?? null))
  } else if (options.includeSitplan === true) {
    for (const target of buildSitplanExportTargets(project, options.mergePlanPages)) {
      pages.push({
        id: target.id,
        scene: {
          id: target.id,
          kind: 'sitplan',
          metadata: {
            floorId: target.floorId,
            ...(target.panelId ? { panelId: target.panelId } : {}),
            ...(target.title ? { exportTitle: target.title } : {}),
          },
        },
        pageSize: getPaperSize(options),
        orientation: 'portrait', // Will be determined by bounds
      })
    }
  }

  if (options.includePanel === true) {
    for (const target of buildPanelExportTargets(project)) {
      pages.push({
        id: target.id,
        scene: {
          id: target.id,
          kind: 'panel',
          metadata:
            target.mode.kind === 'overview'
              ? { exportMode: 'overview' }
              : target.mode.kind === 'hierarchy-surface'
                ? { exportMode: 'hierarchy-surface', surfaceId: target.mode.surfaceId }
                : undefined,
        },
        pageSize: getPaperSize(options),
        orientation: target.orientation,
      })
    }
  }

  const focusedScene = context.focusedScene
  if (!focusedScene) return pages
  return pages.filter((page) => {
    if (focusedScene.kind === 'plan')
      return page.scene.kind === 'sitplan' && page.scene.metadata?.floorId === focusedScene.floorId
    if (focusedScene.kind === 'panel')
      return page.scene.kind === 'panel' && page.id === 'panel-' + focusedScene.panelId
    if (page.scene.kind !== 'eendraad') return false
    const diagramIds = new Set(
      (context.eendraadLayout?.panels ?? [])
        .filter((layout) => layout.panel.id === focusedScene.panelId)
        .map(getPanelDiagramId)
    )
    return diagramIds.size > 0
      ? diagramIds.has(page.id.slice('eendraad-'.length))
      : page.id === 'eendraad-' + focusedScene.panelId
  })
}

interface EendraadOverlayCache {
  byPanelId: Map<string, ReturnType<typeof collectEendraadTextOverlays>>
}

/** Prepare one board's full artwork once and acquire its render slices lazily. */
async function prepareSceneForPage(
  page: PlannedExportPage,
  options: ExportOptions,
  context: ExportContext,
  firstPageNumber: number,
): Promise<PreparedExportPage> {
  switch (page.scene.kind) {
    case 'eendraad': {
      const diagramId = page.scene.id.replace('eendraad-', '')
      const panelLayout = context.eendraadLayout?.panels.find(
        (p) => getPanelDiagramId(p) === diagramId
      )
      if (!panelLayout) {
        throw new ExportError('NO_CONTENT', `Diagram ${diagramId} not found in layout`)
      }
      const fullScene = await prepareEendraadScene(diagramId, 0, null, options, undefined, {
        project: context.project,
        panelLayout,
        wireSegments: context.eendraadWireSegments,
      })
      try {
        const slicing = await calculateEendraadSlices(
          panelLayout, fullScene, undefined, getPaperSize(options),
          getEendraadPackingTitle(context.project, panelLayout.panel),
          getEendraadPackingFreeNotes(context.project, panelLayout)
        )
        if (import.meta.env.DEV && options.packingDebug === true) {
          const { buildEendraadPackingDebug } = await import('./slicing/eendraadPackingDebug')
          slicing.packingDebug = buildEendraadPackingDebug(
            slicing, getPaperSize(options), panelLayout.circuits,
          )
        }
        return createSlicedExportPage(fullScene, diagramId, slicing)
      } catch (error) {
        fullScene.rootNode.destroy()
        throw error
      }
    }
    case 'panel': {
      const panelId = page.scene.id.replace('panel-', '')
      const exportMode = page.scene.metadata?.exportMode
      const surfaceId = page.scene.metadata?.surfaceId
      const scene = await preparePanelScene(
        exportMode === 'overview'
          ? { kind: 'overview' }
          : exportMode === 'hierarchy-surface' && surfaceId
            ? { kind: 'hierarchy-surface', surfaceId }
            : { kind: 'panel', panelId },
        options
      )
      return createSingleSceneExportPage(scene)
    }
    case 'sitplan': {
      if (isSitplanFloorGroupPage(page)) return prepareSitplanFloorGroup(page, options, context, firstPageNumber)
      if (isSitplanSheetPage(page)) return prepareSitplanSheetPage(page, options, context.pageChrome)
      const floorId = page.scene.metadata?.floorId ?? page.scene.id.replace('sitplan-', '')
      const panelId = page.scene.metadata?.panelId ?? null
      const scene = await prepareSitplanScene(floorId, options, panelId)
      if (page.scene.metadata) {
        scene.metadata = { ...(scene.metadata ?? {}), ...page.scene.metadata }
      }
      applyFloorPagePlacement(scene, floorId, context.pageChrome)
      return createSingleSceneExportPage(scene)
    }
    default:
      throw new ExportError('NO_CONTENT', `Unknown scene kind: ${page.scene.kind}`)
  }
}

/**
 * Progress callback interface
 */
export interface ExportProgressCallbacks {
  onProgress?: (progress: number) => void // 0-1
  onPageChange?: (pageId: string) => void
}

/**
 * Main export function with chunked processing and progress callbacks
 */
export async function exportToPDF(
  rawOptions: ExportOptions,
  rawContext: ExportContext,
  progressCallbacks?: ExportProgressCallbacks
): Promise<ExportResult> {
  const options = normalizeExportOptions(rawOptions)
  const context = exportContextForOptions(rawContext, options)
  // Ensure theme is explicit (default to light)
  const exportTheme: ExportOptions['theme'] = options.theme || 'light'
  const isLimitedRasterExport = shouldRasterizePdf(options)
  const originalTheme = useSettingsStore.getState().theme.mode

  const runExport = async (renderTheme: 'light' | 'dark'): Promise<ExportResult> => {
    const diagnostics: ExportDiagnostic[] = []
    let referenceLink: ExportPageReference | null = null
    if (
      context.resolvePageReference &&
      !isLimitedRasterExport &&
      typeof window !== 'undefined' &&
      window.location?.href
    ) {
      try {
        referenceLink = await context.resolvePageReference(context.project, window.location.href)
      } catch (error) {
        logger.warn('[Export] Failed to build page reference; continuing without it.', error)
      }
    }

    // Save interactive UI state so we can restore it after export.
    // - activeFloorId: sitplan provider switches floors
    // - selection/hover: canvases render selection/hover overlays that should never appear in PDF
    const uiState = useUIStore.getState()
    const originalActiveFloorId = options.includeSitplan ? uiState.activeFloorId : null
    const originalSitplanPanelFilterId = options.includeSitplan
      ? uiState.sitplanPanelFilterId
      : null
    const originalActivePanelId = options.includePanel ? uiState.activePanelId : null
    const originalPanelCanvasMode = options.includePanel ? uiState.panelCanvasMode : null
    const originalPanelView = options.includePanel ? uiState.panelView : null
    const originalSelection = uiState.selection
    const originalHover = uiState.hover

    // Clear selection/hover so export clones are rendered without interactive overlays.
    if (originalSelection.type || originalSelection.ids.length > 0) {
      uiState.clearSelection()
    }
    if (originalHover.type || originalHover.ids.length > 0) {
      uiState.clearHover()
    }

    try {
      // Give React/Konva and symbol-image effects a moment to settle after theme switch
      await new Promise((resolve) => requestAnimationFrame(resolve))
      await new Promise((resolve) => requestAnimationFrame(resolve))
      await new Promise((resolve) => setTimeout(resolve, 120))

      // Build export plan
      // One object for every page: prepared scenes record missing plan images against it.
      const pageOptions = { ...options, theme: exportTheme }
      const pages = buildExportPlan(pageOptions, context)

      exportLog(`[Export] Building export plan: ${pages.length} pages`)
      exportLog(`[Export] Options:`, { ...options, theme: exportTheme })
      exportLog(`[Export] Context:`, {
        projectId: context.project.project.id,
        panels: getProjectElectricalPanels(context.project).length,
        floors: selectProjectBuildingFloors(context.project).length,
        eendraadLayoutPanels: context.eendraadLayout?.panels.length ?? 0,
      })

      if (pages.length === 0) {
        throw new ExportError(
          'NO_CONTENT',
          'No pages to export. Please select at least one canvas type.'
        )
      }

      // Pre-pass only compact text descriptors. Full artwork is owned by the
      // current board's page lease and is released before preparing another.
      let eendraadOverlayCache: EendraadOverlayCache | undefined
      const eendraadPages = pages.filter((p) => p.scene.kind === 'eendraad')
      if (eendraadPages.length > 0 && context.eendraadLayout) {
        const overlayByPanelId = new Map<string, ReturnType<typeof collectEendraadTextOverlays>>()
        const exportedLayouts = eendraadPages.flatMap((page) =>
          page.eendraadSheet
            ? page.eendraadSheet.boards.map((board) => board.panelLayout)
            : context.eendraadLayout!.panels.filter(
                (p) => getPanelDiagramId(p) === page.scene.id.replace('eendraad-', '')
              )
        )
        for (const panelLayout of exportedLayouts) {
          const diagramId = getPanelDiagramId(panelLayout)
          const baseOverlays = collectEendraadTextOverlays(panelLayout, exportTheme, context.eendraadLayout.controlLinkNotes)
          // Supply frames share the main panel's id, so notes are matched by panel and then
          // kept per page by anchor position (getTextOverlaysForSlice), as on the canvas.
          const noteOverlays = collectEendraadFreeNoteOverlays(
            queryOneWireNotes(context.project),
            panelLayout.panel.id,
            exportTheme
          )
          const wireLabelOverlays = collectEendraadWireLabelOverlays(
            context.eendraadWireSegments ?? [],
            panelLayout.panel.id,
            exportTheme,
            diagramId
          )
          overlayByPanelId.set(diagramId, [...baseOverlays, ...noteOverlays, ...wireLabelOverlays])
        }
        eendraadOverlayCache = {
          byPanelId: overlayByPanelId,
        }
        exportLog(`[Export] Eendraad metadata pre-pass: ${overlayByPanelId.size} diagrams`)
      }

      // Resolve effective installer profile and shared strings for per-page info block
      const project = context.project
      // No profile at all when hiding: a blank one would still print a country.
      const rawEffectiveProfile = options.hidePersonalDetails
        ? null
        : normalizeInstallerProfile(
            project.project.installerOverride ?? (await getInstallerProfile())
          )
      const brandedProfile = !rawEffectiveProfile
        ? null
        : isLimitedRasterExport
          ? {
              ...rawEffectiveProfile,
              companyNumber: rawEffectiveProfile.companyNumber ?? '',
              email: rawEffectiveProfile.email ?? '',
              mobile: rawEffectiveProfile.mobile ?? '',
              phone: rawEffectiveProfile.phone ?? '',
              logoDataUrl: null,
              signatureDataUrl: null,
            }
          : {
              ...rawEffectiveProfile,
              signatureDataUrl: options.includeSignature
                ? rawEffectiveProfile.signatureDataUrl
                : null,
            }
      // Only a logo that decodes gets the info-block column (matches the canvas).
      const effectiveProfile = brandedProfile?.logoDataUrl
        ? {
            ...brandedProfile,
            logoDataUrl: await resolveInfoBlockLogoForExport(brandedProfile.logoDataUrl),
          }
        : brandedProfile
      if (effectiveProfile?.signatureDataUrl) {
        effectiveProfile.signatureDataUrl = await prepareSignatureImage(
          effectiveProfile.signatureDataUrl, exportTheme === 'dark',
        ).then((image) => image.src).catch(() => null)
      }
      const { language } = useSettingsStore.getState()
      const countryLabel = i18n.t('installation.countryBelgium', 'Belgium')
      const madeWithText = i18n.t('infoBlock.madeWith', {
        brand: getInfoBlockBrandForCurrentDomain(language),
      })
      const headerInstaller = i18n.t('infoBlock.headerInstaller', 'Installer')
      const headerInstallation = i18n.t('infoBlock.headerInstallation', 'Installation address')
      const headerInspectionAgency = i18n.t('project.inspectionAgency', 'Inspection agency')
      const infoBlockNativeWidth = getInfoBlockTotalWidth(
        getInfoBlockColumns(project, { hasLogo: Boolean(effectiveProfile?.logoDataUrl) })
      )
      const fontFamily = getExportFontFamily()
      const infoBlockNativeHeight = getInfoBlockContent(project, effectiveProfile, countryLabel, fontFamily).height
      const pageChrome = { infoBlockNativeWidth, infoBlockNativeHeight, hasReferenceLink: referenceLink != null, paperSize: getPaperSize(options) }

      const getViewTitleForSceneKind = (kind: ExportScene['kind']): string => {
        switch (kind) {
          case 'eendraad':
            return i18n.t('infoBlock.viewTitle.oneWire', 'One-wire diagram')
          case 'sitplan':
            return i18n.t('infoBlock.viewTitle.sitplan', 'Situation plan')
          case 'panel':
            return i18n.t('infoBlock.viewTitle.panel', 'Distribution board')
          default:
            return i18n.t('infoBlock.viewTitle.oneWire', 'One-wire diagram')
        }
      }

      const getEendraadTitle = (panelLayout: BottomUpPanelLayout): string =>
        panelLayout.frameRole === 'supply'
          ? i18n.t('canvas.supplyFrame.title', 'Supply')
          : getPanelDiagramTitleLine(
              project,
              panelLayout.panel,
              i18n.t.bind(i18n),
              context.advancedPanelLabels === true
            )

      // Calculate total operations for progress tracking
      // Each page has: prepare (1) + render (N scenes) + compose (N scenes)
      let totalOperations = 0
      for (const _page of pages) {
        // We'll estimate 1 scene per page initially, then update as we go
        totalOperations += 3 // prepare + render + compose
      }

      let completedOperations = 0
      const updateProgress = () => {
        const progress = totalOperations > 0 ? completedOperations / totalOperations : 0
        progressCallbacks?.onProgress?.(Math.min(progress, 1))
      }

      // Create PDF
      let pdf: ReturnType<typeof createPdfDocument> | null = null
      // Margin of each drawing page (1-based page number), so the page number clears the info box.
      const pageMarginsMm = new Map<number, number>()
      let successfulPages = 0
      let isFirstPage = true

      // Process each page in chunks
      for (let pageIndex = 0; pageIndex < pages.length; pageIndex++) {
        const page = pages[pageIndex]!
        let preparedPage: PreparedExportPage | undefined

        try {
          progressCallbacks?.onPageChange?.(page.id)
          exportLog(`[Export] Processing page: ${page.id} (${page.scene.kind})`)

          // Yield before preparing scene
          await yieldToBrowser()

          // Prepare scenes for this page (may be multiple for eendraad slices)
          preparedPage = page.eendraadSheet
            ? await prepareEendraadSheetPage(
                page.id,
                page.eendraadSheet,
                pageOptions,
                context,
                {
                  renderSvg: (scene) => renderExportSceneSvg(scene, context, exportTheme, renderTheme),
                  getTitle: getEendraadTitle,
                }
              )
            : await prepareSceneForPage(
                page,
                pageOptions,
                { ...context, pageChrome },
                successfulPages + 1
              )
          completedOperations++
          updateProgress()

          if (preparedPage.followUpPages?.length) {
            pages.splice(pageIndex + 1, 0, ...preparedPage.followUpPages)
            totalOperations += preparedPage.followUpPages.length * 3
          }

          // Update total operations based on actual scene count
          const additionalScenes = preparedPage.sceneCount - 1
          if (additionalScenes > 0) {
            totalOperations += additionalScenes * 2 // render + compose for each additional scene
          }

          exportLog(`[Export] Prepared ${preparedPage.sceneCount} scene(s) for page ${page.id}`)

          // Export each scene as a page
          for (let sceneIndex = 0; sceneIndex < preparedPage.sceneCount; sceneIndex++) {
            const scene = preparedPage.acquireScene(sceneIndex)

            exportLog(
              `[Export] Rendering scene ${sceneIndex + 1}/${preparedPage.sceneCount} for page ${page.id}`
            )

            // Yield before rendering
            await yieldToBrowser()

            const svgString = scene.eendraadSheet?.svg ??
              (await renderExportSceneSvg(scene, context, exportTheme, renderTheme))

            completedOperations++
            updateProgress()

            exportLog(
              `[Export] Rendered SVG (${svgString.length} chars) for scene ${sceneIndex + 1}`
            )

            const scenePaperSize = getPaperSize(options)

            // Create PDF if first page
            if (!pdf) {
              const orientation = resolveScenePageOrientation(scene)
              pdf = createPdfDocument(
                getPageDimensions(orientation, scenePaperSize),
                orientation
              )
              await addExportFontToPdf(pdf)
              exportLog(`[Export] Created PDF document (${orientation})`)
            }

            // Add new page if not first
            if (!isFirstPage) {
              const orientation = resolveScenePageOrientation(scene)
              const { width: pageWidthMm, height: pageHeightMm } = getPageDimensions(
                orientation,
                scenePaperSize
              )
              pdf.addPage([pageWidthMm, pageHeightMm], orientation)
              exportLog(`[Export] Added new page (${orientation})`)
            }

            pageMarginsMm.set(pdf.getNumberOfPages(), scene.pageMarginMm ?? PAGE_MARGIN)

            // Create page descriptor for this scene
            const scenePage: ExportPage = {
              id: `${page.id}${preparedPage.sceneCount > 1 ? `-slice-${sceneIndex}` : ''}`,
              scene,
              pageSize: scenePaperSize,
              orientation: resolveScenePageOrientation(scene),
            }

            // Yield before composing
            await yieldToBrowser()

            // Build per-page info block (installer, address, view title) for bottom-right
            const viewTitle = getViewTitleForSceneKind(scene.kind)
            const infoBlockSvg = buildInfoBlockSvg({
              profile: effectiveProfile,
              project,
              viewTitle,
              headerInstaller,
              headerInstallation,
              headerInspectionAgency,
              isDark: exportTheme === 'dark',
              fontFamily,
              countryLabel,
              madeWithText,
              canCustomizeInfoBlock: context.canCustomizeInfoBlock === true && !isLimitedRasterExport,
            })

            // Panel title for eendraad slice pages (top-left on every slice)
            const panelTitle =
              scene.kind === 'eendraad'
                ? (() => {
                    // A sheet draws each board's title above that board.
                    if (scene.eendraadSheet) return null
                    const diagramId = getEendraadSceneDiagramId(scene)
                    const panelLayout = context.eendraadLayout?.panels.find(
                      (p) => getPanelDiagramId(p) === diagramId
                    )
                    return panelLayout ? getEendraadTitle(panelLayout) : null
                  })()
                : scene.kind === 'sitplan'
                  ? (scene.metadata?.exportTitle ?? null)
                  : scene.id === 'panel-overview'
                    ? i18n.t('export.panelRelationOverview', 'Panel relation overview')
                    : null

            // Compose PDF page (main content + info block in reserved zone, optional panel title)
            const placement = isLimitedRasterExport
              ? await composeLimitedRasterPdfPage(
                  pdf,
                  svgString,
                  scenePage,
                  diagnostics,
                  {
                    svgString: infoBlockSvg,
                    nativeWidth: infoBlockNativeWidth,
                    nativeHeight: infoBlockNativeHeight,
                  },
                  panelTitle,
                  exportTheme
                )
              : await composePdfPage(
                  pdf,
                  svgString,
                  scenePage,
                  diagnostics,
                  {
                    svgString: infoBlockSvg,
                    nativeWidth: infoBlockNativeWidth,
                    nativeHeight: infoBlockNativeHeight,
                  },
                  panelTitle,
                  referenceLink,
                  exportTheme
                )

            if (
              !isLimitedRasterExport &&
              scene.kind === 'eendraad' &&
              eendraadOverlayCache &&
              placement
            ) {
              // A sheet draws the labels of each of its boards at that board's place on the page.
              const drawnBoards = scene.eendraadSheet?.boards ?? [{
                diagramId: getEendraadSceneDiagramId(scene),
                circuitIds: (scene.metadata?.circuitIds ?? '').split(',').filter(Boolean),
                placement,
              }]
              for (const board of drawnBoards) {
                const panelLayout = context.eendraadLayout?.panels.find(
                  (candidate) => getPanelDiagramId(candidate) === board.diagramId
                )
                const bounds = scene.eendraadSheet ? board.placement.fitBounds : scene.bounds
                const clipRect = scene.contentClipRect ?? bounds
                const overlays = [
                  ...applyNotePlacementsToOverlays(
                    getTextOverlaysForSlice(
                      eendraadOverlayCache.byPanelId.get(board.diagramId) ?? [],
                      bounds,
                      board.circuitIds,
                      4,
                      clipRect
                    ),
                    scene.eendraadSlice?.notePlacements
                  ),
                  ...collectEendraadSecondaryBusReferenceOverlays(
                    context.eendraadWireSegments ?? [],
                    panelLayout?.panel.id ?? board.diagramId,
                    exportTheme,
                    clipRect,
                    board.diagramId
                  ),
                ]
                if (overlays.length > 0) {
                  drawEendraadTextOverlaysOnPdf(pdf, overlays, board.placement, exportTheme)
                }
              }
            }
            if (
              import.meta.env.DEV &&
              !isLimitedRasterExport &&
              placement &&
              scene.eendraadSlice?.packingDebug
            ) {
              const { drawEendraadPackingDebug } = await import('./eendraadPackingDebugDraw')
              drawEendraadPackingDebug(pdf, scene.eendraadSlice.packingDebug, placement)
            }
            completedOperations++
            updateProgress()

            successfulPages++
            preparedPage.releaseScene()
            isFirstPage = false
            exportLog(`[Export] Successfully added page ${successfulPages}`)
          }
        } catch (error) {
          logger.error(`[Export] Error processing page ${page.id}:`, error)
          diagnostics.push({
            level: 'error',
            code: 'SVG_RENDER_FAILED',
            pageId: page.id,
            canvasKind: page.scene.kind,
            message: `Failed to export page: ${
              describeExportError(error)
            }`,
            details: { error },
          })
          // Continue with other pages
          // Still count as completed operation for progress
          completedOperations += 3
          updateProgress()
        } finally {
          // Includes the active slice and full board on render/compose failure.
          preparedPage?.dispose()
        }

        // Yield after each page
        if (pageIndex < pages.length - 1) {
          await yieldToBrowser()
        }
      }

      // Optional legend page for panel circuits: only when panel pages are included.
      if (options.includePanel && pdf) {
        const legendRows = buildPanelCircuitLegendRows(
          context.project,
          i18n.t('canvas.supplyFrame.title', 'Supply')
        )
        if (legendRows.length > 0) {
          const orientation = 'portrait' as const
          const paperSize = getPaperSize(options)
          const sheet = getPageDimensions(orientation, paperSize)
          const pageSize: [number, number] = [sheet.width, sheet.height]
          const legendLabels = {
            title: i18n.t('circuits.legendTitle', 'Circuit legend'),
            panel: i18n.t('panels.distribution', 'Distribution board'),
            circuit: i18n.t('circuits.code', 'Code'),
            type: i18n.t('circuits.kind', 'Type'),
            protection: i18n.t('protections.title', 'Protections'),
            notes: i18n.t('installation.notes', 'Notes'),
            kindLabels: {
              lighting: i18n.t('circuits.lighting', 'Lighting'),
              sockets: i18n.t('circuits.sockets', 'Sockets'),
              fixed_appliance: i18n.t('circuits.fixed_appliance', 'Fixed appliance'),
              mixed: i18n.t('circuits.mixed', 'Mixed'),
              stove: i18n.t('circuits.stove', 'Stove'),
              solar: i18n.t('circuits.solar', 'Solar'),
              battery: i18n.t('circuits.battery', 'Battery'),
              doorbell: i18n.t('circuits.doorbell', 'Doorbell'),
              subpanel: i18n.t('circuits.subpanel', 'Subpanel'),
              hvac: i18n.t('circuits.hvac', 'HVAC'),
              boiler: i18n.t('circuits.boiler', 'Boiler'),
              heating: i18n.t('circuits.heating', 'Heating'),
              ev: i18n.t('circuits.ev', 'EV charger'),
              empty: i18n.t('circuits.empty', 'Empty circuit'),
              other: i18n.t('circuits.other', 'Other'),
            },
          } as const
          const legendSvgs = buildPanelLegendSvgs(legendRows, fontFamily, legendLabels, exportTheme)
          for (const [legendPageIndex, legendSvg] of legendSvgs.entries()) {
            const legendPageId =
              legendSvgs.length === 1 ? 'panel-legend' : `panel-legend-${legendPageIndex + 1}`
            pdf.addPage(pageSize, orientation)
            if (isLimitedRasterExport) {
              await composeLimitedRasterPdfPage(
                pdf,
                legendSvg,
                {
                  id: legendPageId,
                  scene: {
                    id: legendPageId,
                    kind: 'panel',
                    rootNode: null as unknown as ExportScene['rootNode'],
                    bounds: {
                      x: 0,
                      y: 0,
                      width: A4_PORTRAIT.width,
                      height: A4_PORTRAIT.height,
                      space: 'scene',
                    },
                    preferredOrientation: orientation,
                  },
                  pageSize: paperSize,
                  orientation,
                },
                diagnostics,
                null,
                null,
                exportTheme
              )
            } else {
              await composeFullSvgPage(
                pdf,
                legendSvg,
                legendPageId,
                diagnostics,
                orientation,
                exportTheme,
                paperSize
              )
            }
            successfulPages++
          }
          exportLog(
            `[Export] Added ${legendSvgs.length} panel circuit legend page${legendSvgs.length === 1 ? '' : 's'}`
          )
        }
      }

      /* @project-documents-strip-start */
      // Attached documents follow the drawings. Generated tables render as vector pages.
      if (options.includeDocuments && pdf) {
        const documentPages: Array<{ id: string; svg: string }> = []
        if (
          isCableRoutesEnabled() &&
          isProjectV2(context.project) &&
          cableScheduleDocument('', context.project.assets).includeInExport
        ) {
          const schedule = buildCableSchedule(estimateCableRoutes(context.project).routes, selectProjectWireRuns(context.project))
          const schedulePages = buildCableScheduleSvgPages(
            schedule,
            getCableSchedulePdfLabels(i18n.t),
            fontFamily,
            exportTheme
          )
          schedulePages.forEach((svg, index) =>
            documentPages.push({ id: `document-cable-schedule-${index + 1}`, svg })
          )
          exportLog(`[Export] Added the cable schedule (${schedulePages.length} page(s))`)
        }
        if (
          isProjectV2(context.project) &&
          controlAddressesDocument('', context.project.assets).includeInExport
        ) {
          const table = buildAddressTable(getProjectElectricalPanels(context.project))
          if (table.length > 0) {
            const tablePages = buildAddressTableSvgPages(
              table,
              getAddressTablePdfLabels(i18n.t),
              fontFamily,
              exportTheme
            )
            tablePages.forEach((svg, index) =>
              documentPages.push({ id: `document-control-addresses-${index + 1}`, svg })
            )
            exportLog(`[Export] Added the domotics address table (${tablePages.length} page(s))`)
          }
        }
        
        for (const { id: tablePageId, svg: tableSvg } of documentPages) {
          const orientation = 'landscape' as const
          const paperSize = getPaperSize(options)
          const sheet = getPageDimensions(orientation, paperSize)
          pdf.addPage([sheet.width, sheet.height], orientation)
          if (isLimitedRasterExport) {
            await composeLimitedRasterPdfPage(
              pdf,
              tableSvg,
              {
                id: tablePageId,
                scene: {
                  id: tablePageId,
                  kind: 'panel',
                  rootNode: null as unknown as ExportScene['rootNode'],
                  bounds: {
                    x: 0,
                    y: 0,
                    width: A4_LANDSCAPE.width,
                    height: A4_LANDSCAPE.height,
                    space: 'scene',
                  },
                  preferredOrientation: orientation,
                },
                pageSize: paperSize,
                orientation,
              },
              diagnostics,
              null,
              null,
              exportTheme
            )
          } else {
            await composeFullSvgPage(pdf, tableSvg, tablePageId, diagnostics, orientation, exportTheme, paperSize)
          }
          successfulPages++
        }
      }
      /* @project-documents-strip-end */

      if (!pdf) {
        const errorMessage =
          successfulPages === 0
            ? `No pages were exported. ${diagnostics.length} error(s) occurred.`
            : 'No pages were exported'
        logger.error(`[Export] Export failed: ${errorMessage}`)
        logger.error(`[Export] Diagnostics:`, diagnostics)
        throw new ExportError('NO_CONTENT', errorMessage, undefined, diagnostics)
      }

      let blob = pdf.output('blob')
      let pageCount = successfulPages
      /* @project-documents-strip-start */
      // Uploaded PDFs (selected pages) and images follow, merged into the finished PDF.
      if (options.includeDocuments) {
        const uploads = getExportedProjectDocuments(getProjectDocuments(context.project.assets)).filter(
          (document) => document.kind === 'pdf' || document.kind === 'image'
        )
        if (uploads.length > 0) {
          let renderLimitedPages: Parameters<typeof appendDocumentsToPdf>[3]
          
          const merged = await appendDocumentsToPdf(
            await blob.arrayBuffer(),
            uploads,
            undefined,
            renderLimitedPages,
            getPaperSize(options)
          )
          blob = new Blob([merged.bytes], { type: 'application/pdf' })
          pageCount += merged.addedPages
          for (const failure of merged.failed) {
            logger.warn('[Export] Could not add document to PDF', failure)
            diagnostics.push({
              level: 'error',
              code: 'DOCUMENT_APPEND_FAILED',
              pageId: `document-${failure.id}`,
              message: i18n.t('projectDocuments.exportFailed', { name: failure.name }),
            })
          }
          exportLog(`[Export] Added ${merged.addedPages} page(s) from ${uploads.length} document(s)`)
        }
      }
      /* @project-documents-strip-end */

      // Number the final assembled PDF so attached document pages are included too.
      blob = new Blob([await numberPdfPages(await blob.arrayBuffer(), pageMarginsMm)], { type: 'application/pdf' })

      diagnostics.push(...missingPlanImageDiagnostics(pageOptions))

      // Final progress update
      progressCallbacks?.onProgress?.(1)

      return {
        blob,
        diagnostics,
        pageCount,
      }
    } finally {
      const ui = useUIStore.getState()
      // Restore activeFloorId so sitplan canvas shows what the user had before export
      if (originalActiveFloorId != null) {
        ui.setActiveFloor(originalActiveFloorId)
      }
      if (options.includeSitplan) {
        ui.setSitplanPanelFilterId(originalSitplanPanelFilterId)
      }
      if (options.includePanel) {
        ui.setActivePanelId(originalActivePanelId)
        if (originalPanelCanvasMode) {
          ui.setPanelCanvasMode(originalPanelCanvasMode)
        }
        if (originalPanelView) {
          ui.setPanelView(originalPanelView)
        }
      }
      // Restore selection/hover so the UI returns to the user's context after export
      if (originalSelection) {
        ui.setSelection(originalSelection)
      }
      if (originalHover) {
        ui.setHover(originalHover)
      }
    }
  }

  // Never switch global UI theme during export. Keep the app visually stable.
  return runExport(originalTheme)
}
