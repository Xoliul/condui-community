import { INFO_BLOCK_HEIGHT, INFO_BLOCK_TOTAL_WIDTH } from '@/lib/infoBlockLayout'
import { measureSymbolLabelTextWidth } from '@/lib/symbolLabelTextWidth'
import { getExportFontFamily } from './fontPostProcessor'
import { layoutRectsOverlap } from '@/lib/layout/oneWireBlockLayout'
import {
  A4_LANDSCAPE,
  A4_PORTRAIT,
  getChromeScale,
  getPageDimensions,
  PAGE_MARGIN,
  type ExportPaperSize,
} from './pageSizes'

export const INFO_BLOCK_GAP_MM = 2
export const PANEL_TITLE_HEIGHT_MM = 10
/** QR image edge length in the top-right reference link. */
export const REFERENCE_IMAGE_SIZE_MM = 12.75
/** Gap between the QR image and the top of the hostname line. */
export const REFERENCE_LABEL_GAP_MM = 1.2
/** Hostname line under the QR code. */
export const REFERENCE_URL_FONT_SIZE_PT = 5
/** Baseline of the hostname below the QR image. */
const REFERENCE_LABEL_BASELINE_MM = REFERENCE_LABEL_GAP_MM + 1.8
/** Descenders of the hostname below its baseline. */
const REFERENCE_LABEL_DESCENT_MM = 0.4
/** The hostname may extend this far beyond either side of the image (its `maxWidth` is the image plus twice this). */
const REFERENCE_LABEL_OVERHANG_MM = 2

export interface ReferenceLinkLayoutMm {
  /** The QR image. */
  image: { x: number; y: number; width: number; height: number }
  /** Centre and baseline of the hostname text. */
  labelX: number
  labelBaselineY: number
  labelMaxWidth: number
  /** Everything the QR block inks: image and hostname. The one rectangle other layouts keep clear. */
  ink: { x: number; y: number; width: number; height: number }
}

/** Top-right QR block: drawn by the composer from this, and kept clear by plan placement from the same numbers. */
export function getReferenceLinkLayoutMm(
  pageWidth: number,
  marginMm = PAGE_MARGIN,
  paperSize: ExportPaperSize = 'A4'
): ReferenceLinkLayoutMm {
  const chrome = getChromeScale(paperSize)
  const size = REFERENCE_IMAGE_SIZE_MM * chrome
  const imageX = pageWidth - marginMm - size
  const overhang = REFERENCE_LABEL_OVERHANG_MM * chrome
  return {
    image: { x: imageX, y: marginMm, width: size, height: size },
    labelX: imageX + size / 2,
    labelBaselineY: marginMm + size + REFERENCE_LABEL_BASELINE_MM * chrome,
    labelMaxWidth: size + 2 * overhang,
    ink: {
      x: imageX - overhang,
      y: marginMm,
      width: size + 2 * overhang,
      height: size + (REFERENCE_LABEL_BASELINE_MM + REFERENCE_LABEL_DESCENT_MM) * chrome,
    },
  }
}

/** QR + hostname under it, top-right. Keep in sync with pdfComposer reference link. */
export const EENDRAAD_QR_STACK_HEIGHT_MM = 12.75 + 1.2 + 5
export const EENDRAAD_TOP_CHROME_HEIGHT_MM = Math.max(
  PANEL_TITLE_HEIGHT_MM,
  EENDRAAD_QR_STACK_HEIGHT_MM,
)

/** Keep the info box secondary to the schematic; do not stretch it to half the sheet. */
const INFO_BLOCK_MAX_WIDTH_MM = 96
/** A widened info box (optional columns) may take at most this share of a landscape sheet. */
const INFO_BLOCK_MAX_SHEET_SHARE = 0.6

/** Title band height for the paper size (chrome shrinks on A3). */
export function getPanelTitleHeightMm(paperSize: ExportPaperSize = 'A4'): number {
  return PANEL_TITLE_HEIGHT_MM * getChromeScale(paperSize)
}

/** Top band (title and QR) that the one-wire schematic starts below. */
export function getEendraadTopChromeHeightMm(paperSize: ExportPaperSize = 'A4'): number {
  return EENDRAAD_TOP_CHROME_HEIGHT_MM * getChromeScale(paperSize)
}

/**
 * A dense one-wire (compact packing) draws its info box at this share of the usual
 * size so more of the sheet is left to the schematic. Decided once per board.
 */
export const DENSE_EENDRAAD_INFO_BLOCK_SCALE = 0.8

export function getInfoBlockReservedZoneMm(
  orientation: 'landscape' | 'portrait',
  nativeWidth = INFO_BLOCK_TOTAL_WIDTH,
  paperSize: ExportPaperSize = 'A4',
  nativeHeight = INFO_BLOCK_HEIGHT,
  scale = 1
): { widthMm: number; heightMm: number } {
  const full = getFullInfoBlockReservedZoneMm(orientation, nativeWidth, paperSize, nativeHeight)
  return scale === 1 ? full : { widthMm: full.widthMm * scale, heightMm: full.heightMm * scale }
}

function getFullInfoBlockReservedZoneMm(
  orientation: 'landscape' | 'portrait',
  nativeWidth: number,
  paperSize: ExportPaperSize,
  nativeHeight: number
): { widthMm: number; heightMm: number } {
  // The standard info box has the same absolute width cap on every sheet; A3
  // shrinks it so it takes a smaller share of the larger page. Optional columns
  // (inspection agency, installer logo) widen the box at the same text size, up
  // to a share of the sheet; only beyond that does the whole box scale down.
  const landscapeUsableWidth = A4_LANDSCAPE.width - PAGE_MARGIN * 2
  const chromeScale = getChromeScale(paperSize)
  const standardWidthMm =
    Math.min(landscapeUsableWidth * 0.36, INFO_BLOCK_MAX_WIDTH_MM) * chromeScale
  const grownWidthMm = standardWidthMm * Math.max(1, nativeWidth / INFO_BLOCK_TOTAL_WIDTH)
  const aspect = nativeHeight / nativeWidth
  if (orientation === 'landscape') {
    const widthMm = Math.min(grownWidthMm, landscapeUsableWidth * INFO_BLOCK_MAX_SHEET_SHARE)
    return { widthMm, heightMm: widthMm * aspect }
  }
  const portraitUsableWidth = A4_PORTRAIT.width - PAGE_MARGIN * 2
  const widthMm = Math.min(grownWidthMm, portraitUsableWidth)
  return { widthMm, heightMm: widthMm * aspect }
}

export function getPdfContentHeightMm(
  orientation: 'landscape' | 'portrait',
  options: {
    hasInfoBlock: boolean
    hasPanelTitle: boolean
    infoBlockNativeWidth?: number
    infoBlockNativeHeight?: number
    paperSize?: ExportPaperSize
    /** Page margin of this page; defaults to the usual 15 mm. */
    marginMm?: number
    /** Info box size relative to the usual one (see `DENSE_EENDRAAD_INFO_BLOCK_SCALE`); defaults to 1. */
    infoBlockScale?: number
  }
): number {
  const paperSize = options.paperSize ?? 'A4'
  const page = getPageDimensions(orientation, paperSize)
  const usableHeight = page.height - (options.marginMm ?? PAGE_MARGIN) * 2
  let height = usableHeight - (options.hasPanelTitle ? getPanelTitleHeightMm(paperSize) : 0)
  if (options.hasInfoBlock) {
    height -=
      getInfoBlockReservedZoneMm(orientation, options.infoBlockNativeWidth, paperSize, options.infoBlockNativeHeight, options.infoBlockScale).heightMm +
      INFO_BLOCK_GAP_MM
  }
  return Math.max(20, height)
}

/**
 * Max paint area below the title/QR band. The info box is a separate
 * bottom-right obstacle; scale must clear it via
 * `limitEendraadScaleToInfoBlockCollision`.
 */
export function getEendraadSchematicAreaMm(
  orientation: 'landscape' | 'portrait',
  paperSize: ExportPaperSize = 'A4',
  marginMm = PAGE_MARGIN
): {
  widthMm: number
  heightMm: number
} {
  const page = getPageDimensions(orientation, paperSize)
  return {
    widthMm: page.width - marginMm * 2,
    heightMm: Math.max(
      20,
      page.height - marginMm * 2 - getEendraadTopChromeHeightMm(paperSize)
    ),
  }
}

export function getEendraadSchematicTopMm(paperSize: ExportPaperSize = 'A4', marginMm = PAGE_MARGIN): number {
  return marginMm + getEendraadTopChromeHeightMm(paperSize)
}

/** Title lines are measured at this size and padded for glyph overhang and font fallback. */
const TITLE_MEASURE_FONT_PX = 100
const TITLE_WIDTH_SAFETY = 1.06

/**
 * Painted width of the page title: the bold first line at 3.5 mm x chrome and any further
 * lines at 85 % (see `setTitleLines` in pdfComposer), measured with the export font.
 */
export function getEendraadTitleReserveWidthMm(title: string, paperSize: ExportPaperSize = 'A4'): number {
  const fontSizeMm = 3.5 * getChromeScale(paperSize)
  const family = `${getExportFontFamily()}, Figtree, sans-serif`
  const lines = title.split('\n')
  const widthMm = Math.max(
    0,
    ...lines.map((line, index) =>
      (measureSymbolLabelTextWidth(line, family, TITLE_MEASURE_FONT_PX, index === 0 ? 'bold' : 'normal') /
        TITLE_MEASURE_FONT_PX) *
      fontSizeMm * (index === 0 ? 1 : 0.85) * TITLE_WIDTH_SAFETY
    )
  )
  return Math.min(getEendraadSchematicAreaMm('landscape', paperSize).widthMm, widthMm)
}

/** Ascender and descender extent of the export font, as a share of the font size. */
const TITLE_ASCENT_EM = 0.76
const TITLE_DESCENT_EM = 0.22
const TITLE_DESCENDER_GLYPHS = /[gjpqy,;()[\]{}|]/

/**
 * Ink box of the painted page title: from the ascender of the first line (baseline at
 * PAGE_MARGIN + 4 x chrome) to the descender of the last line, as far as it has descender
 * glyphs. This is what the schematic must clear, not the whole 10 mm title band.
 */
export function getEendraadTitleInkBoxMm(
  title: string,
  paperSize: ExportPaperSize = 'A4',
  marginMm = PAGE_MARGIN,
): { x: number; y: number; width: number; height: number } {
  const chrome = getChromeScale(paperSize)
  const fontSizeMm = 3.5 * chrome
  const lines = title.split('\n')
  const firstBaseline = marginMm + 4 * chrome
  const top = firstBaseline - TITLE_ASCENT_EM * fontSizeMm
  const lastIndex = lines.length - 1
  const lastBaseline = firstBaseline + lastIndex * fontSizeMm * 1.15
  const lastFontMm = fontSizeMm * (lastIndex === 0 ? 1 : 0.85)
  const bottom =
    lastBaseline + (TITLE_DESCENDER_GLYPHS.test(lines[lastIndex] ?? '') ? TITLE_DESCENT_EM * lastFontMm : 0)
  return {
    x: marginMm,
    y: top,
    width: getEendraadTitleReserveWidthMm(title, paperSize),
    height: Math.min(bottom, marginMm + getPanelTitleHeightMm(paperSize)) - top,
  }
}

/** Separate corner obstacles allow a tall central trunk to use the top margin. */
export function getEendraadTopObstaclesMm(
  paperSize: ExportPaperSize = 'A4',
  title?: string,
  marginMm = PAGE_MARGIN,
): Array<{ x: number; y: number; width: number; height: number }> {
  const page = getPageDimensions('landscape', paperSize)
  const chrome = getChromeScale(paperSize)
  return [
    title == null
      ? {
          x: marginMm,
          y: marginMm,
          width: getEendraadSchematicAreaMm('landscape', paperSize, marginMm).widthMm,
          height: getPanelTitleHeightMm(paperSize),
        }
      : getEendraadTitleInkBoxMm(title, paperSize, marginMm),
    {
      x: page.width - marginMm - (REFERENCE_IMAGE_SIZE_MM + 2) * chrome,
      y: marginMm,
      width: (REFERENCE_IMAGE_SIZE_MM + 4) * chrome,
      height: getEendraadTopChromeHeightMm(paperSize),
    },
  ]
}

/** PDF info-box rectangle used as a one-wire collision obstacle. */
export function getEendraadInfoBlockObstacleMm(
  orientation: 'landscape' | 'portrait' = 'landscape',
  nativeWidth?: number,
  paperSize: ExportPaperSize = 'A4',
  nativeHeight = INFO_BLOCK_HEIGHT,
  infoScale = 1,
  marginMm = PAGE_MARGIN
): { x: number; y: number; width: number; height: number } {
  const page = getPageDimensions(orientation, paperSize)
  const reserved = getInfoBlockReservedZoneMm(orientation, nativeWidth, paperSize, nativeHeight, infoScale)
  return {
    x: page.width - marginMm - reserved.widthMm,
    y: page.height - marginMm - reserved.heightMm,
    width: reserved.widthMm,
    height: reserved.heightMm,
  }
}

/**
 * Shrink a candidate scale until a full-width schematic of `packHeightPx`
 * clears the info-box obstacle. The bus runs along the bottom of every page,
 * so the reserved corner is a real collision, not overlay space.
 */
export function limitEendraadScaleToInfoBlockCollision(
  packHeightPx: number,
  scale: number,
  nativeWidth?: number,
  paperSize: ExportPaperSize = 'A4',
  schematicTopMmOverride?: number,
  nativeHeight = INFO_BLOCK_HEIGHT,
  infoScale = 1,
  marginMm = PAGE_MARGIN
): number {
  const height = Math.max(packHeightPx, 1)
  const area = getEendraadSchematicAreaMm('landscape', paperSize, marginMm)
  const obstacle = getEendraadInfoBlockObstacleMm('landscape', nativeWidth, paperSize, nativeHeight, infoScale, marginMm)
  const topMm = schematicTopMmOverride ?? getEendraadSchematicTopMm(paperSize, marginMm)
  let next = scale
  const schematicRect = () => ({
    x: marginMm,
    y: topMm,
    width: area.widthMm,
    height: height * next,
  })
  if (layoutRectsOverlap(schematicRect(), obstacle, INFO_BLOCK_GAP_MM)) {
    next = Math.min(next, (obstacle.y - INFO_BLOCK_GAP_MM - topMm) / height)
  }
  return Math.max(0.01, next)
}
