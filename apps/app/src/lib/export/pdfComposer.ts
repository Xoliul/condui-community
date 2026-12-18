/**
 * PDF page composition
 * Handles adding SVG content to PDF pages with proper scaling and positioning.
 * The info block is a bottom-right obstacle. One-wire schematics sit below the
 * title/QR and scale down until that reserved rectangle is clear.
 */

import { describeExportError } from './describeExportError'
import { withSvg2PdfImageSources } from './svg2pdfImageSources'
import type { jsPDF } from 'jspdf'
import { svg2pdf } from 'svg2pdf.js'

/** svg2pdf with raster images passed as blob URLs (see svg2pdfImageSources). */
function renderSvgToPdf(
  element: Element,
  pdf: jsPDF,
  options: { width: number; height: number }
): Promise<jsPDF> {
  return withSvg2PdfImageSources(element, () => svg2pdf(element, pdf, options))
}

import type {
  ExportPage,
  ExportDiagnostic,
  ComposedPagePlacement,
  ExportPageReference,
  ExportTheme,
} from './types'
import { getChromeScale, getPageDimensions, PAGE_MARGIN, type ExportPaperSize } from './pageSizes'
import { getExportFontFamily } from './fontPostProcessor'
import { INFO_BLOCK_HEIGHT } from '@/lib/infoBlockLayout'
import { exportLog } from './exportLogger'
import { appendScaleRulerToSvg, buildScaleRuler, drawScaleRulerToPdf, getPageScaleRulerBoxMm, type ScaleRuler } from './sitplanScaleRuler'
import {
  getEendraadInfoBlockObstacleMm,
  getEendraadSchematicAreaMm,
  INFO_BLOCK_GAP_MM,
  getPanelTitleHeightMm,
  getReferenceLinkLayoutMm,
  REFERENCE_URL_FONT_SIZE_PT,
  getEendraadSchematicTopMm,
  getInfoBlockReservedZoneMm,
  getPdfContentHeightMm,
  limitEendraadScaleToInfoBlockCollision,
} from './pdfPageLayout'
import { getThemeColors } from '@/lib/theme/colors'
import { drawLimitedWatermark, LIMITED_RASTER_JPEG_QUALITY } from './limitedWatermark'
import { appendLimitedInspectionStamps } from './limitedInspectionStamp'


export function getEendraadSchematicPlacement(
  bounds: { x: number; y: number; width: number; height: number; space?: 'scene' },
  globalScale: number,
  paperSize: ExportPaperSize = 'A4',
  infoBlockNativeWidth?: number,
  schematicTopMm?: number,
  infoBlockNativeHeight?: number,
  infoBlockScale = 1,
  marginMm = PAGE_MARGIN,
): {
  scale: number
  viewBox: string
  scaledWidth: number
  scaledHeight: number
  x: number
  y: number
  fitBounds: { x: number; y: number; width: number; height: number; space: 'scene' }
} {
  const { widthMm: contentWidth } = getEendraadSchematicAreaMm('landscape', paperSize, marginMm)
  // Never shrink to fit a wide leftover. Clip horizontally instead so symbols
  // stay large relative to the title and QR. Ordinary scenes retain the
  // conservative info-box clearance; compact scenes have regional approval.
  // Compact packing has already checked the painted regions on every page.
  // Its left feeder may extend beside the box; rechecking the full bounds here
  // would discard that approved placement and recreate the empty bus-to-box gap.
  const scale = schematicTopMm == null
    ? limitEendraadScaleToInfoBlockCollision(bounds.height, globalScale, infoBlockNativeWidth, paperSize, undefined, infoBlockNativeHeight, infoBlockScale, marginMm)
    : Math.min(globalScale,
        (getPageDimensions('landscape', paperSize).height - marginMm - schematicTopMm) /
          Math.max(bounds.height, 1))
  const viewWidth = Math.min(bounds.width, contentWidth / Math.max(scale, 0.01))
  const scaledWidth = viewWidth * scale
  const scaledHeight = bounds.height * scale
  // Center a short schematic in the sheet instead of pinning it under the title,
  // but never let it slide down into the info box.
  const topMm = schematicTopMm ?? getEendraadSchematicTopMm(paperSize, marginMm)
  const area = getEendraadSchematicAreaMm('landscape', paperSize, marginMm)
  const obstacleTop = getEendraadInfoBlockObstacleMm('landscape', infoBlockNativeWidth, paperSize, infoBlockNativeHeight, infoBlockScale, marginMm).y
  const clearance = Math.max(0, obstacleTop - INFO_BLOCK_GAP_MM - topMm - scaledHeight)
  const offsetY = schematicTopMm == null
    ? Math.min(Math.max(0, (area.heightMm - scaledHeight) / 2), clearance)
    : 0
  return {
    scale,
    viewBox: `${bounds.x} ${bounds.y} ${viewWidth} ${bounds.height}`,
    scaledWidth,
    scaledHeight,
    x: marginMm + (contentWidth - scaledWidth) / 2,
    y: topMm + offsetY,
    fitBounds: {
      x: bounds.x,
      y: bounds.y,
      width: viewWidth,
      height: bounds.height,
      space: 'scene',
    },
  }
}
const LIMITED_RASTER_DPI = 174

/**
 * When provided, the info block is drawn in the bottom-right of the page and
 * the main content is confined to the area above it (no overlap).
 */
export interface PdfPageInfoBlock {
  /** Pre-built SVG string for the info block (from buildInfoBlockSvg). */
  svgString: string
  /** Native SVG width; used to reserve the correct aspect-ratio-aware page zone. */
  nativeWidth: number
  nativeHeight?: number
}

export function addReferenceLinkToPdf(
  pdf: jsPDF,
  referenceLink: ExportPageReference,
  pageWidth: number,
  exportTheme: ExportTheme,
  paperSize: ExportPaperSize = 'A4',
  marginMm = PAGE_MARGIN
): void {
  const chrome = getChromeScale(paperSize)
  const colors = getThemeColors(exportTheme)
  const { image, labelX, labelBaselineY, labelMaxWidth } = getReferenceLinkLayoutMm(pageWidth, marginMm, paperSize)

  pdf.addImage(referenceLink.imageDataUrl, 'PNG', image.x, image.y, image.width, image.height)
  pdf.link(image.x, image.y, image.width, image.height, {
    url: referenceLink.url,
  })
  pdf.setFont(getExportFontFamily(), 'normal')
  pdf.setFontSize(REFERENCE_URL_FONT_SIZE_PT * chrome)
  pdf.setTextColor(colors.secondaryText)
  pdf.text(referenceLink.displayHost, labelX, labelBaselineY, {
    align: 'center',
    maxWidth: labelMaxWidth,
  })
  pdf.setTextColor(colors.textColor)
}

/**
 * The scale ruler a situation-plan page prints, with its box; null when the page has no known plan
 * scale. A page without a fitted placement draws the plan above a full-width info band, where only a
 * ruler that stays beside the info box (not lifted above it) is clear of the plan.
 */
function resolvePageScaleRuler(
  page: ExportPage,
  orientation: 'landscape' | 'portrait',
  pageMargin: number,
  paperSize: ExportPaperSize,
  infoBlock: PdfPageInfoBlock | null | undefined,
  mmPerUnit: number
): { ruler: ScaleRuler; box: { x: number; y: number; width: number; height: number } } | null {
  if (page.scene.kind !== 'sitplan') return null
  const ruler = buildScaleRuler(mmPerUnit, page.scene.planUnitsPerMeter)
  if (!ruler) return null
  const info = infoBlock?.svgString
    ? {
        nativeWidth: infoBlock.nativeWidth,
        nativeHeight: infoBlock.nativeHeight,
        scale: page.scene.sitplanPlacement?.infoBlockScale,
      }
    : null
  const box = getPageScaleRulerBoxMm(orientation, pageMargin, info, paperSize)
  if (!page.scene.sitplanPlacement && box.y < getPageScaleRulerBoxMm(orientation, pageMargin, null, paperSize).y) return null
  return { ruler, box }
}

function getScaleRulerColors(exportTheme: ExportTheme) {
  const colors = getThemeColors(exportTheme)
  return { ink: colors.textColor, paper: colors.background }
}

function paintPdfPageBackground(
  pdf: jsPDF,
  pageWidth: number,
  pageHeight: number,
  exportTheme: ExportTheme
): void {
  pdf.setFillColor(getThemeColors(exportTheme).background)
  pdf.rect(0, 0, pageWidth, pageHeight, 'F')
}

/**
 * Compute reserved zone for the info block (bottom-right). Same scale on all pages:
 * landscape = half usable width; portrait = same physical size (capped by page width).
 */
/** Writes a page title; extra lines (after "\n") sit below in a smaller regular face and stay inside the title band. */
function setTitleLines(svgDoc: Document, titleText: Element, title: string, fontSizeMm: number) {
  const [first = '', ...rest] = title.split('\n')
  if (rest.length === 0) {
    titleText.textContent = title
    return
  }
  const svgNs = 'http://www.w3.org/2000/svg'
  const head = svgDoc.createElementNS(svgNs, 'tspan')
  head.textContent = first
  titleText.appendChild(head)
  rest.forEach((line) => {
    const tspan = svgDoc.createElementNS(svgNs, 'tspan')
    tspan.setAttribute('x', titleText.getAttribute('x') ?? '0')
    tspan.setAttribute('dy', String(fontSizeMm * 1.15))
    tspan.setAttribute('font-size', String(fontSizeMm * 0.85))
    tspan.setAttribute('font-weight', 'normal')
    tspan.textContent = line
    titleText.appendChild(tspan)
  })
}

/**
 * Compose a PDF page from an SVG string
 *
 * @param pdf jsPDF document instance
 * @param svgString SVG string to add (main diagram/content)
 * @param page Export page descriptor
 * @param diagnostics Diagnostics array to append errors to
 * @param infoBlock When provided, drawn in bottom-right; main content is scaled to avoid overlap
 * @param panelTitle When provided (eendraad slice pages), drawn in top-left; content is shifted down
 */
export async function composePdfPage(
  pdf: jsPDF,
  svgString: string,
  page: ExportPage,
  diagnostics: ExportDiagnostic[],
  infoBlock?: PdfPageInfoBlock | null,
  panelTitle?: string | null,
  referenceLink?: ExportPageReference | null,
  exportTheme: ExportTheme = 'light'
): Promise<ComposedPagePlacement | null> {
  try {
    // Reset jsPDF font state at the start of every composed page so that
    // bold/italic settings from previous pages (e.g. circuit notes overlays)
    // don't leak into svg2pdf's text rendering on this page.
    const exportFontFamily = getExportFontFamily()
    pdf.setFont(exportFontFamily, 'normal')

    const orientation: 'landscape' | 'portrait' =
      page.orientation ||
      (page.scene.bounds.width > page.scene.bounds.height ? 'landscape' : 'portrait')

    const paperSize: ExportPaperSize = page.pageSize ?? 'A4'
    // This page's margin: 15 mm, or the compact one when its drawing would print undersized.
    const pageMargin = page.scene.pageMarginMm ?? PAGE_MARGIN
    const { width: pageWidth, height: pageHeight } = getPageDimensions(orientation, paperSize)
    const themeColors = getThemeColors(exportTheme)
    paintPdfPageBackground(pdf, pageWidth, pageHeight, exportTheme)
    const usableWidth = pageWidth - pageMargin * 2
    const contentWidth = usableWidth
    const contentHeight = getPdfContentHeightMm(orientation, {
      hasInfoBlock: !!infoBlock?.svgString,
      hasPanelTitle: !!panelTitle,
      infoBlockNativeWidth: infoBlock?.nativeWidth,
      infoBlockNativeHeight: infoBlock?.nativeHeight,
      paperSize,
      marginMm: pageMargin,
    })
    const contentX = pageMargin
    let contentY = pageMargin

    if (panelTitle) {
      contentY = pageMargin + getPanelTitleHeightMm(paperSize)
    }

    const bounds = page.scene.bounds
    const isEendraadSlice = !!page.scene.eendraadSlice
    const eendraadPlacement = isEendraadSlice
      ? getEendraadSchematicPlacement(
          bounds,
          page.scene.eendraadSlice!.globalScale,
          paperSize,
          infoBlock?.nativeWidth,
          page.scene.eendraadSlice!.schematicTopMm,
          infoBlock?.nativeHeight,
          page.scene.eendraadSlice!.infoBlockScale,
          pageMargin,
        )
      : null
    // A situation-plan page prints exactly what its placement decision computed.
    const sitplanPlacement = page.scene.sitplanPlacement
    const scale = eendraadPlacement
      ? eendraadPlacement.scale
      : (sitplanPlacement?.scale ?? Math.min(contentWidth / bounds.width, contentHeight / bounds.height))
    const scaledWidth = eendraadPlacement?.scaledWidth ?? bounds.width * scale
    const scaledHeight = eendraadPlacement?.scaledHeight ?? bounds.height * scale
    const x = eendraadPlacement?.x ?? sitplanPlacement?.xMm ?? contentX + (contentWidth - scaledWidth) / 2
    const y = eendraadPlacement?.y ?? sitplanPlacement?.yMm ?? contentY + (contentHeight - scaledHeight) / 2
    const viewBox = eendraadPlacement?.viewBox ?? `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`

    exportLog(
      `[Export] Composing page: content area ${contentWidth.toFixed(0)}x${contentHeight.toFixed(0)}mm, scaled ${scaledWidth.toFixed(2)}x${scaledHeight.toFixed(2)}mm at (${x.toFixed(2)}, ${y.toFixed(2)})mm`
    )

    const parser = new DOMParser()
    const svgDoc = parser.parseFromString(svgString, 'image/svg+xml')
    const svgElement = svgDoc.documentElement

    svgElement.setAttribute('viewBox', viewBox)
    svgElement.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    svgElement.setAttribute('width', `${scaledWidth}`)
    svgElement.setAttribute('height', `${scaledHeight}`)

    const positionedSvg = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'svg')
    positionedSvg.setAttribute('width', `${pageWidth}mm`)
    positionedSvg.setAttribute('height', `${pageHeight}mm`)
    positionedSvg.setAttribute('viewBox', `0 0 ${pageWidth} ${pageHeight}`)

    if (panelTitle) {
      const titleText = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'text')
      titleText.setAttribute('x', String(pageMargin))
      titleText.setAttribute('y', String(pageMargin + 4 * getChromeScale(paperSize)))
      titleText.setAttribute('font-size', String(3.5 * getChromeScale(paperSize)))
      titleText.setAttribute('font-weight', 'bold')
      titleText.setAttribute('font-family', 'sans-serif')
      titleText.setAttribute('fill', themeColors.textColor)
      setTitleLines(svgDoc, titleText, panelTitle, 3.5 * getChromeScale(paperSize))
      positionedSvg.appendChild(titleText)
    }

    const positionedGroup = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'g')
    positionedGroup.setAttribute('transform', `translate(${x}, ${y})`)
    const contentSvg = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'svg')
    contentSvg.setAttribute('width', `${scaledWidth}`)
    contentSvg.setAttribute('height', `${scaledHeight}`)
    contentSvg.setAttribute('viewBox', viewBox)
    contentSvg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    // Ensure diagram text (including technical labels) starts from a clean font state.
    // Any explicit bold/italic from the original SVG is preserved on the individual <text> nodes.
    contentSvg.setAttribute('font-weight', 'normal')
    contentSvg.setAttribute('font-style', 'normal')
    while (svgElement.firstChild) {
      contentSvg.appendChild(svgElement.firstChild)
    }

    // Normalize text nodes so inherited bold/italic from groups (e.g. panel titles)
    // does not leak into technical labels or other neutral text.
    const textNodes = contentSvg.querySelectorAll('text')
    textNodes.forEach((textEl) => {
      // If a text node doesn't explicitly opt into italic, force it back to normal
      // so any parent/group font-style doesn't leak.
      const fontStyleAttr = textEl.getAttribute('font-style')
      if (!fontStyleAttr) {
        textEl.setAttribute('font-style', 'normal')
      }
      // If a text node doesn't have its own font-weight, let it inherit "normal"
      // from contentSvg; explicit bold nodes keep their own font-weight.
      // (No change needed when font-weight is already present.)
    })
    if (page.scene.contentClipRect) {
      const clip = page.scene.contentClipRect
      const clipId = 'sliceClip-' + Math.random().toString(36).slice(2, 10)
      const defs = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'defs')
      const clipPath = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'clipPath')
      clipPath.setAttribute('id', clipId)
      const clipRect = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'rect')
      clipRect.setAttribute('x', String(clip.x))
      clipRect.setAttribute('y', String(clip.y))
      clipRect.setAttribute('width', String(clip.width))
      clipRect.setAttribute('height', String(clip.height))
      clipPath.appendChild(clipRect)
      defs.appendChild(clipPath)

      const clipGroup = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'g')
      clipGroup.setAttribute('clip-path', `url(#${clipId})`)

      while (contentSvg.firstChild) {
        const child = contentSvg.firstChild as Element
        contentSvg.removeChild(child)
        clipGroup.appendChild(child)
      }

      contentSvg.appendChild(defs)
      contentSvg.appendChild(clipGroup)
    }
    positionedGroup.appendChild(contentSvg)
    positionedSvg.appendChild(positionedGroup)

    if (infoBlock?.svgString) {
      const { widthMm: boxW, heightMm: boxH } = getInfoBlockReservedZoneMm(
        orientation,
        infoBlock.nativeWidth,
        paperSize,
        infoBlock.nativeHeight,
        page.scene.eendraadSlice?.infoBlockScale ?? page.scene.sitplanPlacement?.infoBlockScale
      )
      const boxX = pageWidth - pageMargin - boxW
      const boxY = pageHeight - pageMargin - boxH
      const infoBlockSvgDoc = parser.parseFromString(infoBlock.svgString, 'image/svg+xml')
      const infoBlockSvgEl = infoBlockSvgDoc.documentElement
      infoBlockSvgEl.setAttribute('width', `${boxW}`)
      infoBlockSvgEl.setAttribute('height', `${boxH}`)
      infoBlockSvgEl.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      const infoGroup = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'g')
      infoGroup.setAttribute('transform', `translate(${boxX}, ${boxY})`)
      const infoInner = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'svg')
      infoInner.setAttribute('width', `${boxW}`)
      infoInner.setAttribute('height', `${boxH}`)
      infoInner.setAttribute('viewBox', `0 0 ${infoBlock.nativeWidth} ${infoBlock.nativeHeight ?? INFO_BLOCK_HEIGHT}`)
      infoInner.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      while (infoBlockSvgEl.firstChild) {
        const node = infoBlockSvgEl.firstChild
        infoInner.appendChild(svgDoc.importNode(node, true))
        node.remove()
      }
      infoGroup.appendChild(infoInner)
      positionedSvg.appendChild(infoGroup)
    }

    await renderSvgToPdf(positionedSvg, pdf, {
      width: pageWidth,
      height: pageHeight,
    })

    if (referenceLink) {
      addReferenceLinkToPdf(pdf, referenceLink, pageWidth, exportTheme, paperSize, pageMargin)
    }

    const rulerPlacement = resolvePageScaleRuler(page, orientation, pageMargin, paperSize, infoBlock, scale)
    if (rulerPlacement) {
      drawScaleRulerToPdf(pdf, rulerPlacement.ruler, rulerPlacement.box, getScaleRulerColors(exportTheme), exportFontFamily)
    }

    return {
      contentX: x,
      contentY: y,
      contentWidth: scaledWidth,
      contentHeight: scaledHeight,
      fitBounds: eendraadPlacement?.fitBounds ?? bounds,
      scale,
    }
  } catch (error) {
    diagnostics.push({
      level: 'error',
      code: 'PDF_COMPOSE_FAILED',
      pageId: page.id,
      message: `Failed to compose PDF page: ${describeExportError(error)}`,
      details: { error },
    })
    throw error
  }
}

function mmToRasterPx(mm: number): number {
  return Math.max(1, Math.round((mm / 25.4) * LIMITED_RASTER_DPI))
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error(`Could not load image: ${src}`))
    image.src = src
  })
}

function grayscaleCanvasInPlace(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d')
  if (!context) return
  const imageData = context.getImageData(0, 0, canvas.width, canvas.height)
  const data = imageData.data
  for (let index = 0; index < data.length; index += 4) {
    const gray = Math.round(
      data[index]! * 0.299 + data[index + 1]! * 0.587 + data[index + 2]! * 0.114
    )
    const indexed = Math.round(gray / 32) * 32
    data[index] = indexed
    data[index + 1] = indexed
    data[index + 2] = indexed
  }
  context.putImageData(imageData, 0, 0)
}

async function addLimitedWatermark(
  canvas: HTMLCanvasElement,
  exportTheme: ExportTheme
): Promise<void> {
  const context = canvas.getContext('2d')
  if (!context) return
  await drawLimitedWatermark(
    context,
    canvas.width,
    canvas.height,
    getThemeColors(exportTheme).textColor
  )
}

async function rasterizeSvgPageToDataUrl(
  positionedSvg: SVGSVGElement,
  exportTheme: ExportTheme
): Promise<string> {
  const serializer = new XMLSerializer()
  const svgText = serializer.serializeToString(positionedSvg)
  const blob = new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  try {
    const image = await loadImage(url)
    const widthPx = mmToRasterPx(Number(positionedSvg.getAttribute('data-page-width-mm') ?? '210'))
    const heightPx = mmToRasterPx(
      Number(positionedSvg.getAttribute('data-page-height-mm') ?? '297')
    )
    const canvas = document.createElement('canvas')
    canvas.width = widthPx
    canvas.height = heightPx
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Could not create raster export canvas')
    context.drawImage(image, 0, 0, widthPx, heightPx)
    grayscaleCanvasInPlace(canvas)
    await addLimitedWatermark(canvas, exportTheme)
    context.save()
    context.globalCompositeOperation = 'destination-over'
    context.fillStyle = getThemeColors(exportTheme).background
    context.fillRect(0, 0, widthPx, heightPx)
    context.restore()
    return canvas.toDataURL('image/jpeg', LIMITED_RASTER_JPEG_QUALITY)
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Compose a locked-project PDF page as a single low-resolution grayscale raster image.
 * This intentionally avoids svg2pdf so the exported page does not contain vector SVG content.
 */
export async function composeLimitedRasterPdfPage(
  pdf: jsPDF,
  svgString: string,
  page: ExportPage,
  diagnostics: ExportDiagnostic[],
  infoBlock?: PdfPageInfoBlock | null,
  panelTitle?: string | null,
  exportTheme: ExportTheme = 'light'
): Promise<ComposedPagePlacement | null> {
  try {
    const orientation: 'landscape' | 'portrait' =
      page.orientation ||
      (page.scene.bounds.width > page.scene.bounds.height ? 'landscape' : 'portrait')

    const paperSize: ExportPaperSize = page.pageSize ?? 'A4'
    // This page's margin: 15 mm, or the compact one when its drawing would print undersized.
    const pageMargin = page.scene.pageMarginMm ?? PAGE_MARGIN
    const { width: pageWidth, height: pageHeight } = getPageDimensions(orientation, paperSize)
    const themeColors = getThemeColors(exportTheme)
    const usableWidth = pageWidth - pageMargin * 2
    const contentWidth = usableWidth
    const contentHeight = getPdfContentHeightMm(orientation, {
      hasInfoBlock: !!infoBlock?.svgString,
      hasPanelTitle: !!panelTitle,
      infoBlockNativeWidth: infoBlock?.nativeWidth,
      infoBlockNativeHeight: infoBlock?.nativeHeight,
      paperSize,
      marginMm: pageMargin,
    })
    const contentX = pageMargin
    let contentY = pageMargin

    if (panelTitle) {
      contentY = pageMargin + getPanelTitleHeightMm(paperSize)
    }

    const bounds = page.scene.bounds
    const isEendraadSlice = !!page.scene.eendraadSlice
    const eendraadPlacement = isEendraadSlice
      ? getEendraadSchematicPlacement(
          bounds,
          page.scene.eendraadSlice!.globalScale,
          paperSize,
          infoBlock?.nativeWidth,
          page.scene.eendraadSlice!.schematicTopMm,
          infoBlock?.nativeHeight,
          page.scene.eendraadSlice!.infoBlockScale,
          pageMargin,
        )
      : null
    // A situation-plan page prints exactly what its placement decision computed.
    const sitplanPlacement = page.scene.sitplanPlacement
    const scale = eendraadPlacement
      ? eendraadPlacement.scale
      : (sitplanPlacement?.scale ?? Math.min(contentWidth / bounds.width, contentHeight / bounds.height))
    const scaledWidth = eendraadPlacement?.scaledWidth ?? bounds.width * scale
    const scaledHeight = eendraadPlacement?.scaledHeight ?? bounds.height * scale
    const x = eendraadPlacement?.x ?? sitplanPlacement?.xMm ?? contentX + (contentWidth - scaledWidth) / 2
    const y = eendraadPlacement?.y ?? sitplanPlacement?.yMm ?? contentY + (contentHeight - scaledHeight) / 2
    const viewBox = eendraadPlacement?.viewBox ?? `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`

    const parser = new DOMParser()
    const svgDoc = parser.parseFromString(svgString, 'image/svg+xml')
    const svgElement = svgDoc.documentElement
    svgElement.setAttribute('viewBox', viewBox)
    svgElement.setAttribute('preserveAspectRatio', 'xMidYMid meet')

    const positionedSvg = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'svg')
    positionedSvg.setAttribute('width', `${pageWidth}mm`)
    positionedSvg.setAttribute('height', `${pageHeight}mm`)
    positionedSvg.setAttribute('viewBox', `0 0 ${pageWidth} ${pageHeight}`)
    positionedSvg.setAttribute('data-page-width-mm', String(pageWidth))
    positionedSvg.setAttribute('data-page-height-mm', String(pageHeight))

    if (panelTitle) {
      const titleText = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'text')
      titleText.setAttribute('x', String(pageMargin))
      titleText.setAttribute('y', String(pageMargin + 4 * getChromeScale(paperSize)))
      titleText.setAttribute('font-size', String(3.5 * getChromeScale(paperSize)))
      titleText.setAttribute('font-weight', 'bold')
      titleText.setAttribute('font-family', 'sans-serif')
      titleText.setAttribute('fill', themeColors.textColor)
      setTitleLines(svgDoc, titleText, panelTitle, 3.5 * getChromeScale(paperSize))
      positionedSvg.appendChild(titleText)
    }

    const positionedGroup = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'g')
    positionedGroup.setAttribute('transform', `translate(${x}, ${y})`)
    const contentSvg = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'svg')
    contentSvg.setAttribute('width', `${scaledWidth}`)
    contentSvg.setAttribute('height', `${scaledHeight}`)
    contentSvg.setAttribute('viewBox', viewBox)
    contentSvg.setAttribute('preserveAspectRatio', 'xMidYMid meet')
    contentSvg.setAttribute('font-weight', 'normal')
    contentSvg.setAttribute('font-style', 'normal')
    while (svgElement.firstChild) {
      contentSvg.appendChild(svgElement.firstChild)
    }
    if (page.scene.contentClipRect) {
      const clip = page.scene.contentClipRect
      const clipId = 'limitedSliceClip-' + Math.random().toString(36).slice(2, 10)
      const defs = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'defs')
      const clipPath = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'clipPath')
      clipPath.setAttribute('id', clipId)
      const clipRect = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'rect')
      clipRect.setAttribute('x', String(clip.x))
      clipRect.setAttribute('y', String(clip.y))
      clipRect.setAttribute('width', String(clip.width))
      clipRect.setAttribute('height', String(clip.height))
      clipPath.appendChild(clipRect)
      defs.appendChild(clipPath)
      const clipGroup = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'g')
      clipGroup.setAttribute('clip-path', `url(#${clipId})`)
      while (contentSvg.firstChild) {
        const child = contentSvg.firstChild as Element
        contentSvg.removeChild(child)
        clipGroup.appendChild(child)
      }
      contentSvg.appendChild(defs)
      contentSvg.appendChild(clipGroup)
    }
    positionedGroup.appendChild(contentSvg)
    positionedSvg.appendChild(positionedGroup)

    let limitedInfoBlockZone: { x: number; y: number; width: number; height: number } | null = null
    if (infoBlock?.svgString) {
      const { widthMm: boxW, heightMm: boxH } = getInfoBlockReservedZoneMm(
        orientation,
        infoBlock.nativeWidth,
        paperSize,
        infoBlock.nativeHeight,
        page.scene.eendraadSlice?.infoBlockScale ?? page.scene.sitplanPlacement?.infoBlockScale
      )
      const boxX = pageWidth - pageMargin - boxW
      const boxY = pageHeight - pageMargin - boxH
      const infoBlockSvgDoc = parser.parseFromString(infoBlock.svgString, 'image/svg+xml')
      const infoBlockSvgEl = infoBlockSvgDoc.documentElement
      const infoGroup = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'g')
      infoGroup.setAttribute('transform', `translate(${boxX}, ${boxY})`)
      const infoInner = svgDoc.createElementNS('http://www.w3.org/2000/svg', 'svg')
      infoInner.setAttribute('width', `${boxW}`)
      infoInner.setAttribute('height', `${boxH}`)
      infoInner.setAttribute('viewBox', `0 0 ${infoBlock.nativeWidth} ${infoBlock.nativeHeight ?? INFO_BLOCK_HEIGHT}`)
      infoInner.setAttribute('preserveAspectRatio', 'xMidYMid meet')
      while (infoBlockSvgEl.firstChild) {
        const node = infoBlockSvgEl.firstChild
        infoInner.appendChild(svgDoc.importNode(node, true))
        node.remove()
      }
      infoGroup.appendChild(infoInner)
      positionedSvg.appendChild(infoGroup)
      limitedInfoBlockZone = { x: boxX, y: boxY, width: boxW, height: boxH }
    }

    const limitedRuler = resolvePageScaleRuler(page, orientation, pageMargin, paperSize, infoBlock, scale)
    if (limitedRuler) {
      appendScaleRulerToSvg(svgDoc, positionedSvg, limitedRuler.ruler, limitedRuler.box, getScaleRulerColors(exportTheme))
    }

    appendLimitedInspectionStamps(svgDoc, positionedSvg, {
      pageWidthMm: pageWidth,
      pageMarginMm: pageMargin,
      chromeScale: getChromeScale(paperSize),
      textColor: themeColors.textColor,
      infoBlock: limitedInfoBlockZone,
    })

    const dataUrl = await rasterizeSvgPageToDataUrl(positionedSvg, exportTheme)
    pdf.addImage(dataUrl, 'JPEG', 0, 0, pageWidth, pageHeight)

    return {
      contentX: x,
      contentY: y,
      contentWidth: scaledWidth,
      contentHeight: scaledHeight,
      fitBounds: eendraadPlacement?.fitBounds ?? bounds,
      scale,
    }
  } catch (error) {
    diagnostics.push({
      level: 'error',
      code: 'PDF_COMPOSE_FAILED',
      pageId: page.id,
      message: `Failed to compose limited PDF page: ${describeExportError(error)}`,
      details: { error },
    })
    throw error
  }
}

/**
 * Compose a full-page SVG without additional layout (used for legend or similar pages).
 */
export async function composeFullSvgPage(
  pdf: jsPDF,
  svgString: string,
  pageId: string,
  diagnostics: ExportDiagnostic[],
  orientation: 'portrait' | 'landscape' = 'portrait',
  exportTheme: ExportTheme = 'light',
  paperSize: ExportPaperSize = 'A4'
): Promise<void> {
  try {
    // These pages are laid out for A4; a larger sheet prints them enlarged.
    const design = getPageDimensions(orientation)
    const { width: pageWidth, height: pageHeight } = getPageDimensions(orientation, paperSize)
    paintPdfPageBackground(pdf, pageWidth, pageHeight, exportTheme)

    const parser = new DOMParser()
    const svgDoc = parser.parseFromString(svgString, 'image/svg+xml')
    const svgElement = svgDoc.documentElement
    svgElement.setAttribute('width', `${pageWidth}`)
    svgElement.setAttribute('height', `${pageHeight}`)
    svgElement.setAttribute('viewBox', `0 0 ${design.width} ${design.height}`)

    await renderSvgToPdf(svgElement, pdf, {
      width: pageWidth,
      height: pageHeight,
    })
  } catch (error) {
    diagnostics.push({
      level: 'error',
      code: 'PDF_COMPOSE_FAILED',
      pageId,
      message: `Failed to compose SVG page: ${describeExportError(error)}`,
      details: { error },
    })
    throw error
  }
}

/**
 * Create a new PDF document with the specified page size
 * Re-exported from svgToPdf for convenience
 */
export { createPdfDocument } from './svgToPdf'
