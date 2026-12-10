/**
 * Scale ruler of a printed situation plan. Every plan page is printed at the scale that fills it, so
 * each page shows its own scale: an alternating bar with round-metre ticks and the ratio, bottom-left
 * inside the margin. The ruler is a fixed-size page obstacle (like the info box and QR code) so plan
 * placement keeps the drawing clear of it; this module owns both its box and what is drawn in it.
 */

import type { jsPDF } from 'jspdf'
import { getEendraadInfoBlockObstacleMm, INFO_BLOCK_GAP_MM } from './pdfPageLayout'
import { getPageDimensions, type ExportPaperSize } from './pageSizes'

interface MmRect {
  x: number
  y: number
  width: number
  height: number
}

/** The bar is never longer than this on paper. */
const MAX_BAR_MM = 40
/** Reserved box: the longest bar, the ratio text after it. */
const BOX_WIDTH_MM = 54
const BOX_HEIGHT_MM = 5
/** The bar starts this far inside the box so the "0" label stays in it. */
const BAR_INSET_MM = 1
const BAR_TOP_MM = 2.9
const BAR_HEIGHT_MM = 1.5
const LABEL_BASELINE_MM = 2.1
const LABEL_FONT_PT = 5
const RATIO_GAP_MM = 5
const LINE_WIDTH_MM = 0.15

export interface ScaleRuler {
  /** Bar length in the unit shown, and the unit. */
  length: number
  unit: 'm' | 'cm'
  /** Bar length on paper. */
  barMm: number
  /** Tick positions along the bar (mm from its start) and their labels; the last label carries the unit. */
  ticks: Array<{ xMm: number; label: string }>
  /** Printed ratio denominator, rounded for reading (1:200). */
  ratio: number
}

/** 1, 2, 5 times a power of ten. */
function niceLengthsDescending(): number[] {
  const values: number[] = []
  for (let exp = 6; exp >= -2; exp--) for (const m of [5, 2, 1]) values.push(m * 10 ** exp)
  return values
}

function formatNumber(value: number): string {
  return String(Number(value.toPrecision(6)))
}

/** Denominator rounded to what a reader can use: whole below 100, two significant figures above. */
export function roundScaleRatio(denominator: number): number {
  if (denominator < 100) return Math.max(1, Math.round(denominator))
  const magnitude = 10 ** (Math.floor(Math.log10(denominator)) - 1)
  return Math.round(denominator / magnitude) * magnitude
}

/**
 * The ruler for a plan printed at `mmPerUnit` mm per plan unit when a metre is `unitsPerMeter` plan
 * units; null when the scale is unknown (an imported plan whose calibration was skipped).
 */
export function buildScaleRuler(mmPerUnit: number, unitsPerMeter: number | null | undefined): ScaleRuler | null {
  if (!(mmPerUnit > 0) || !(unitsPerMeter != null && unitsPerMeter > 0) || !Number.isFinite(mmPerUnit * unitsPerMeter)) return null
  const mmPerMeter = mmPerUnit * unitsPerMeter
  const lengthM = niceLengthsDescending().find((candidate) => candidate * mmPerMeter <= MAX_BAR_MM + 1e-6)
  if (lengthM == null) return null
  const barMm = lengthM * mmPerMeter
  const unit: 'm' | 'cm' = lengthM >= 1 ? 'm' : 'cm'
  const factor = unit === 'm' ? 1 : 100
  const length = lengthM * factor
  // 5 -> five steps of 1, otherwise two halves (1 -> 2 x 0.5, 2 -> 2 x 1).
  const mantissa = Math.round(length / 10 ** Math.floor(Math.log10(length)))
  const steps = mantissa === 5 ? 5 : 2
  const ticks = Array.from({ length: steps + 1 }, (_, i) => {
    const value = (length * i) / steps
    return { xMm: (barMm * i) / steps, label: i === steps ? `${formatNumber(value)} ${unit}` : formatNumber(value) }
  })
  return { length, unit, barMm, ticks, ratio: roundScaleRatio(1000 / mmPerMeter) }
}

/** Where the ruler sits: bottom-left inside the margin, or just above the info box when that is wide enough to reach it. */
export function getScaleRulerBoxMm(
  orientation: 'landscape' | 'portrait',
  marginMm: number,
  infoBlock: MmRect | null,
  paperSize: ExportPaperSize = 'A4'
): MmRect {
  const page = getPageDimensions(orientation, paperSize)
  const box = { x: marginMm, y: page.height - marginMm - BOX_HEIGHT_MM, width: BOX_WIDTH_MM, height: BOX_HEIGHT_MM }
  if (!infoBlock) return box
  const reachesInfoBlock = box.x + box.width + INFO_BLOCK_GAP_MM > infoBlock.x
  return reachesInfoBlock ? { ...box, y: infoBlock.y - INFO_BLOCK_GAP_MM - BOX_HEIGHT_MM } : box
}

/** The ruler box of a page, given the info box it is drawn with (same arguments as the composer's info box). */
export function getPageScaleRulerBoxMm(
  orientation: 'landscape' | 'portrait',
  marginMm: number,
  info: { nativeWidth?: number; nativeHeight?: number; scale?: number } | null,
  paperSize: ExportPaperSize = 'A4'
): MmRect {
  const infoBlock = info
    ? getEendraadInfoBlockObstacleMm(orientation, info.nativeWidth, paperSize, info.nativeHeight, info.scale ?? 1, marginMm)
    : null
  return getScaleRulerBoxMm(orientation, marginMm, infoBlock, paperSize)
}

export interface ScaleRulerColors {
  /** Bar outline, dark segments and text. */
  ink: string
  /** Light segments. */
  paper: string
}

/** Draws the ruler into `box` as vector graphics. */
export function drawScaleRulerToPdf(pdf: jsPDF, ruler: ScaleRuler, box: MmRect, colors: ScaleRulerColors, fontFamily: string): void {
  const barX = box.x + BAR_INSET_MM
  const barY = box.y + BAR_TOP_MM
  pdf.setLineWidth(LINE_WIDTH_MM)
  pdf.setDrawColor(colors.ink)
  for (let i = 0; i < ruler.ticks.length - 1; i++) {
    const from = ruler.ticks[i]!.xMm
    const to = ruler.ticks[i + 1]!.xMm
    pdf.setFillColor(i % 2 === 0 ? colors.ink : colors.paper)
    pdf.rect(barX + from, barY, to - from, BAR_HEIGHT_MM, 'FD')
  }
  pdf.setFont(fontFamily, 'normal')
  pdf.setFontSize(LABEL_FONT_PT)
  pdf.setTextColor(colors.ink)
  for (const tick of ruler.ticks) {
    pdf.text(tick.label, barX + tick.xMm, box.y + LABEL_BASELINE_MM, { align: 'center' })
  }
  pdf.text(`1:${ruler.ratio}`, barX + ruler.barMm + RATIO_GAP_MM, barY + BAR_HEIGHT_MM - 0.1)
}

const SVG_NS = 'http://www.w3.org/2000/svg'

/** Draws the same ruler into a page SVG (millimetre user units) for the rasterized limited export. */
export function appendScaleRulerToSvg(doc: Document, parent: Element, ruler: ScaleRuler, box: MmRect, colors: ScaleRulerColors): void {
  const barX = box.x + BAR_INSET_MM
  const barY = box.y + BAR_TOP_MM
  const group = doc.createElementNS(SVG_NS, 'g')
  group.setAttribute('data-scale-ruler', '')
  for (let i = 0; i < ruler.ticks.length - 1; i++) {
    const from = ruler.ticks[i]!.xMm
    const to = ruler.ticks[i + 1]!.xMm
    const rect = doc.createElementNS(SVG_NS, 'rect')
    rect.setAttribute('x', String(barX + from))
    rect.setAttribute('y', String(barY))
    rect.setAttribute('width', String(to - from))
    rect.setAttribute('height', String(BAR_HEIGHT_MM))
    rect.setAttribute('fill', i % 2 === 0 ? colors.ink : colors.paper)
    rect.setAttribute('stroke', colors.ink)
    rect.setAttribute('stroke-width', String(LINE_WIDTH_MM))
    group.appendChild(rect)
  }
  const mmPerPt = 25.4 / 72
  const addText = (label: string, x: number, y: number, anchor: 'start' | 'middle') => {
    const text = doc.createElementNS(SVG_NS, 'text')
    text.setAttribute('x', String(x))
    text.setAttribute('y', String(y))
    text.setAttribute('font-family', 'sans-serif')
    text.setAttribute('font-size', String(LABEL_FONT_PT * mmPerPt))
    text.setAttribute('fill', colors.ink)
    text.setAttribute('text-anchor', anchor)
    text.textContent = label
    group.appendChild(text)
  }
  for (const tick of ruler.ticks) addText(tick.label, barX + tick.xMm, box.y + LABEL_BASELINE_MM, 'middle')
  addText(`1:${ruler.ratio}`, barX + ruler.barMm + RATIO_GAP_MM, barY + BAR_HEIGHT_MM - 0.1, 'start')
  parent.appendChild(group)
}
