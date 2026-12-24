/**
 * Core type definitions for the export system
 */

import type Konva from 'konva'
import type { ProjectAddress, ProjectPartyContact, WireSegment } from '@/types/schema'
import type { BottomUpLayoutResult } from '@/lib/layout/bottomUpLayout'

import type { ExportPaperSize } from '@/lib/export/pageSizes'
import type { PlanGraphicExportDescriptor } from '@/lib/export/planGraphicSvgInject'
import type { SymbolExportDescriptor } from '@/lib/export/symbolSvgInject'
import type { AnnotationProject } from '@/lib/projectV2/annotations'
import type { ProjectWithOptionalV2Building } from '@/lib/projectV2/buildingFloors'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import type { SceneGeometryQuery } from '@/lib/sceneGeometry'

/**
 * Export theme option - always explicit, default 'light'
 */
export type ExportTheme = 'light' | 'dark'

/**
 * Export options with explicit theme
 */
export interface ExportOptions {
  includeEendraad: boolean
  includePanel: boolean
  includeSitplan: boolean
  /** Merge multi-panel sitplan exports into one page per floor. */
  mergePlanPages: boolean
  /** Split floors that would print symbols unreadably small into an overview plus detail pages. Defaults to true. */
  splitLargePlans?: boolean
  includeInstallDates: boolean
  /** Dev only (`import.meta.env.DEV`): draw colored packing overlays on one-wire vector pages. Always false in production. */
  packingDebug?: boolean
  /** Paper format of every page the export draws (uploaded PDFs keep their own size). Defaults to A4. */
  paperSize?: ExportPaperSize
  /** A3 only: print every one-wire board complete, together on one page when still readable. */
  eendraadFitOnePage?: boolean
  /** Include the effective installer signature in PDF info blocks. */
  includeSignature: boolean
  /** Append attached documents marked for export (hosted Documents feature). */
  includeDocuments?: boolean
  /**
   * Leave out everything that identifies the people or the address, for a PDF posted publicly.
   * Switches signature, documents and the editable copy off (see `personalDetails.ts`).
   */
  hidePersonalDetails?: boolean
  theme: ExportTheme // Always required, no optional
  
}



/** Fills defaults for persisted or partial export option objects. */
export function normalizeExportOptions(
  options: Partial<ExportOptions> &
    Pick<ExportOptions, 'includeEendraad' | 'includePanel' | 'includeSitplan' | 'theme'>
): ExportOptions {
  // Export selections are persisted in UI state and may come from older or
  // partially migrated documents. Treat only the explicit boolean `true` as
  // enabled so a stale truthy value such as the string "false" can never add
  // an unintended one-wire page to a panel-only export.
  const includeEendraad = options.includeEendraad === true
  const includePanel = options.includePanel === true
  const includeSitplan = options.includeSitplan === true
  const mergePlanPages = options.mergePlanPages === true
  const hidePersonalDetails = options.hidePersonalDetails === true

  

  return {
    includeEendraad,
    includePanel,
    includeSitplan,
    mergePlanPages,
    splitLargePlans: options.splitLargePlans !== false,
    includeInstallDates: options.includeInstallDates ?? false,
    packingDebug: import.meta.env.DEV && options.packingDebug === true,
    paperSize: options.paperSize === 'A3' ? 'A3' : 'A4',
    eendraadFitOnePage: options.paperSize === 'A3' && options.eendraadFitOnePage === true,
    includeSignature: !hidePersonalDetails && (options.includeSignature ?? true),
    includeDocuments: !hidePersonalDetails && options.includeDocuments === true,
    hidePersonalDetails,
    theme: options.theme,
    
  }
}

export interface ExportPageReference {
  url: string
  displayHost: string
  imageDataUrl: string
}

/**
 * Scene coordinate space - enforces single coordinate system
 */
export interface SceneBounds {
  x: number
  y: number
  width: number
  height: number
  space: 'scene' // Type-level enforcement
}

/**
 * When present, this eendraad slice uses a fixed scale and main-bus Y so all
 * slice pages align and use the same scale.
 */
export interface EendraadSliceExportMeta {
  /** Scale (mm per scene pixel) so full diagram height fits page; same for all slices. */
  globalScale: number
  /** Main bus Y in scene coordinates; kept at same page Y on every slice. */
  mainBusY: number
  /** Approved export-only top position; painted regions may pass beside the info box. */
  schematicTopMm?: number
  /** Share of the usual info-box size, decided once per dense board; the page draws exactly this. */
  infoBlockScale?: number
  /** Circuit notes placed differently on this page only (anchor in scene px, wrapped text), to clear the title or the top edge. */
  notePlacements?: EendraadNotePlacement[]
  /** The supply feed label drawn on two lines on every page of this board. */
  feedLabelLines?: [string, string]
  /** Dev only: what packing worked from on this page, drawn as colored overlays. */
  packingDebug?: EendraadPackingDebug
}

interface DebugRect {
  x: number
  y: number
  width: number
  height: number
}

/** Dev-only description of how one page of a compact-packed board was packed (scene px). */
export interface EendraadPackingDebug {
  header: string
  paperSize: ExportPaperSize
  /** Page margin this page was laid out with, in mm. */
  marginMm: number
  title: string
  infoWidth?: number
  infoHeight?: number
  infoScale: number
  /** This page's core range and the overlap rendered on both sides. */
  core: DebugRect
  overlapPx: number
  /** Merged paint of the packing model, roughly one rectangle per circuit. */
  regions: DebugRect[]
  /** Everything drawn on this page (real ink, notes, feed label) in scene px, clipped to the page's core range. */
  content: DebugRect[]
  notes: Array<{ rect: DebugRect; tag: string; from?: { x: number; y: number; toX: number; toY: number } }>
  feedLabel?: { rect: DebugRect; wrapped: boolean }
}

/** A vertical circuit note moved, re-wrapped, or both, by export packing. */
export interface EendraadNotePlacement {
  circuitId: string
  /** Note anchor in scene px: column centre, and the end of the text. */
  x: number
  y: number
  /** Note text with explicit line breaks. */
  text: string
}

/** One board on a one-wire sheet that holds several, with where its drawing landed. */
export interface EendraadSheetBoardScene {
  diagramId: string
  circuitIds: string[]
  placement: ComposedPagePlacement
}

/** What a situation-plan page prints at: the plan's top-left corner and scale on the page, in mm. */
export interface SitplanPagePlacement {
  orientation: 'landscape' | 'portrait'
  marginMm: number
  /** Page mm per plan unit. */
  scale: number
  xMm: number
  yMm: number
  /** Printed symbol edge in mm (0 when the page has no symbols). */
  symbolMm: number
  /** Size of the info box relative to the usual one: 1, or `DENSE_EENDRAAD_INFO_BLOCK_SCALE` on a compact-chrome page. */
  infoBlockScale: number
}

/** Page chrome measured once per export; plan pages are fitted around it. */
export interface ExportPageChrome {
  infoBlockNativeWidth: number
  infoBlockNativeHeight: number
  hasReferenceLink: boolean
  /** Paper the pages are drawn on; A4 when absent. */
  paperSize?: ExportPaperSize
}

/**
 * Isolated export scene - self-contained, no live references
 */
export interface ExportScene {
  id: string // e.g. "panel-abc123" or "eendraad-slice-0"
  kind: 'eendraad' | 'panel' | 'sitplan'
  /** Theme already baked into rootNode. Target-themed SVG assets are injected after conversion. */
  renderedTheme?: ExportTheme
  rootNode: Konva.Group | Konva.Layer // Isolated clone, not live node
  bounds: SceneBounds // Must match rootNode coordinate space
  preferredOrientation?: 'portrait' | 'landscape'
  metadata?: Record<string, string>
  /** Page margin of this page in mm; absent means the usual PAGE_MARGIN. Decided per page by `resolvePageMarginMm`. */
  pageMarginMm?: number
  /** Plan units per metre of the floor a situation-plan page shows; absent when its scale is unknown (no scale ruler then). */
  planUnitsPerMeter?: number
  /**
   * Set for situation-plan pages: the orientation, margin, scale and offset decided by `choosePagePlacement`; the composer draws exactly this.
   * A one-wire sheet is already laid out in page mm and sets it at scale 1.
   */
  sitplanPlacement?: SitplanPagePlacement
  /** Set for a one-wire sheet: the finished SVG of the page in mm, and the boards on it. `rootNode` is then empty. */
  eendraadSheet?: { svg: string; boards: EendraadSheetBoardScene[] }
  /** Set for eendraad slice exports: fixed scale and main-bus Y for alignment. */
  eendraadSlice?: EendraadSliceExportMeta
  /**
   * When set (e.g. slice overlap), clip rendered content to this rect in scene coords.
   * Same coordinate system as bounds; used so overlap is drawn but only this rect is visible.
   */
  contentClipRect?: SceneBounds
  /** Sitplan catalog graphics injected into SVG after Konva export (preserves rotation). */
  planGraphicExports?: PlanGraphicExportDescriptor[]
  /** Catalog symbol images removed before Konva export and injected as vectors afterward. */
  symbolExports?: SymbolExportDescriptor[]
}

export interface ComposedPagePlacement {
  contentX: number
  contentY: number
  contentWidth: number
  contentHeight: number
  fitBounds: SceneBounds
  scale: number
}

/**
 * Export page descriptor - what goes on one PDF page
 */
export interface ExportPage {
  id: string
  scene: ExportScene
  pageSize: ExportPaperSize
  orientation: 'portrait' | 'landscape'
}

/** A page whose scene will be created during export. */
export type PlannedExportPage = Omit<ExportPage, 'scene'> & {
  scene: Pick<ExportScene, 'id' | 'kind' | 'metadata'>
}

/**
 * Diagnostic information for export issues
 */
export interface ExportDiagnostic {
  level: 'info' | 'warn' | 'error'
  code:
    | 'STAGE_UNAVAILABLE'
    | 'NO_CONTENT'
    | 'BOUNDS_INVALID'
    | 'SLICE_VALIDATION_FAILED'
    | 'SVG_RENDER_FAILED'
    | 'PDF_COMPOSE_FAILED'
    | 'THEME_SWITCH_FAILED'
    | 'DOCUMENT_APPEND_FAILED'
    | 'PLAN_IMAGE_MISSING'
  pageId?: string
  canvasKind?: 'eendraad' | 'panel' | 'sitplan'
  message: string
  details?: Record<string, unknown>
}

/**
 * Export result with diagnostics
 */
export interface ExportResult {
  blob: Blob
  diagnostics: ExportDiagnostic[]
  pageCount: number
}

export type ExportProjectInstallerOverride = {
  name: string
  address: ProjectAddress
  companyNumber?: string
  email?: string
  mobile?: string
  phone?: string
  signatureDataUrl: string | null
  logoDataUrl: string | null
}

export type ExportProject = ProjectWithOptionalV2Electrical &
  ProjectWithOptionalV2Building &
  AnnotationProject & {
    project: {
      id: string
      name?: string
      installerOverride?: ExportProjectInstallerOverride
      inspectionAgency?: ProjectPartyContact
      showInspectionAgencyInInfoBlock?: boolean
      showConduiBranding?: boolean
      installerHeading?: string
      yearOfConstruction?: number
      installDateColors?: Record<string, string>
    }
  }

/**
 * Export context for building export plan
 */
export interface ExportContext {
  project: ExportProject
  eendraadLayout: BottomUpLayoutResult | null
  eendraadWireSegments?: WireSegment[]
  /** Local focused preview only. When set, export builds only this requested scene. */
  focusedScene?: SceneGeometryQuery
  resolvePageReference?: (
    project: ExportProject,
    baseHref: string
  ) => Promise<ExportPageReference | null>
  advancedPanelLabels?: boolean
  canCustomizeInfoBlock?: boolean
  /** Set by the export once the info block and reference link are known. */
  pageChrome?: ExportPageChrome
}

/**
 * Error class for export failures
 */
export class ExportError extends Error {
  constructor(
    public code: ExportDiagnostic['code'],
    message: string,
    public details?: Record<string, unknown>,
    public diagnostics?: ExportDiagnostic[]
  ) {
    super(message)
    this.name = 'ExportError'
  }
}
