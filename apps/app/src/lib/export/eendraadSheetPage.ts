/**
 * Draws the one-wire boards of one A3 sheet. Boards are prepared, turned into SVG and released
 * one after another, so only one board's artwork is in memory at a time.
 */

import Konva from 'konva'
import { getPanelDiagramId, type BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import { getThemeColors } from '@/lib/theme/colors'
import { getPageDimensions } from './pageSizes'
import { createSingleSceneExportPage, type PreparedExportPage } from './preparedExportPage'
import { prepareEendraadScene } from './sceneProviders/eendraadSceneProvider'
import {
  SHEET_TITLE_BASELINE_MM,
  SHEET_TITLE_FONT_MM,
  SHEET_TITLE_LINE_STEP_EM,
  type EendraadSheetLayout,
  type SheetBoardPlacement,
} from './slicing/eendraadSheetFit'
import type { EendraadSheetBoardScene, ExportContext, ExportOptions, ExportScene } from './types'

const SVG_NS = 'http://www.w3.org/2000/svg'
/** Scene px drawn around a board's measured bounds, so text just outside them is not cut off. */
const BLEED_PX = 12

function appendTitle(doc: Document, parent: Element, title: string, board: SheetBoardPlacement, color: string): void {
  const text = doc.createElementNS(SVG_NS, 'text')
  text.setAttribute('x', String(board.titleXMm))
  text.setAttribute('y', String(board.titleYMm + SHEET_TITLE_BASELINE_MM))
  text.setAttribute('font-size', String(SHEET_TITLE_FONT_MM))
  text.setAttribute('font-weight', 'bold')
  text.setAttribute('font-family', 'sans-serif')
  text.setAttribute('fill', color)
  const [first = '', ...rest] = title.split('\n')
  if (rest.length === 0) {
    text.textContent = first
  } else {
    const head = doc.createElementNS(SVG_NS, 'tspan')
    head.textContent = first
    text.appendChild(head)
    for (const line of rest) {
      const tspan = doc.createElementNS(SVG_NS, 'tspan')
      tspan.setAttribute('x', String(board.titleXMm))
      tspan.setAttribute('dy', String(SHEET_TITLE_FONT_MM * SHEET_TITLE_LINE_STEP_EM))
      tspan.setAttribute('font-size', String(SHEET_TITLE_FONT_MM * 0.85))
      tspan.setAttribute('font-weight', 'normal')
      tspan.textContent = line
      text.appendChild(tspan)
    }
  }
  parent.appendChild(text)
}

function appendBoard(doc: Document, parent: Element, svg: string, placement: EendraadSheetBoardScene['placement']): void {
  const source = new DOMParser().parseFromString(svg, 'image/svg+xml').documentElement
  const { fitBounds } = placement
  const group = doc.createElementNS(SVG_NS, 'g')
  group.setAttribute('transform', `translate(${placement.contentX}, ${placement.contentY})`)
  const inner = doc.createElementNS(SVG_NS, 'svg')
  inner.setAttribute('width', String(placement.contentWidth))
  inner.setAttribute('height', String(placement.contentHeight))
  inner.setAttribute('viewBox', `${fitBounds.x} ${fitBounds.y} ${fitBounds.width} ${fitBounds.height}`)
  inner.setAttribute('preserveAspectRatio', 'xMidYMid meet')
  inner.setAttribute('font-weight', 'normal')
  inner.setAttribute('font-style', 'normal')
  while (source.firstChild) {
    inner.appendChild(doc.importNode(source.firstChild, true))
    source.firstChild.remove()
  }
  group.appendChild(inner)
  parent.appendChild(group)
}

/** Where a board's drawing, bleed included, sits on the page. */
export function getSheetBoardPlacement(board: SheetBoardPlacement, scale: number): EendraadSheetBoardScene['placement'] {
  const fitBounds = {
    x: board.bounds.x - BLEED_PX,
    y: board.bounds.y - BLEED_PX,
    width: board.bounds.width + 2 * BLEED_PX,
    height: board.bounds.height + 2 * BLEED_PX,
    space: 'scene' as const,
  }
  return {
    contentX: board.xMm - BLEED_PX * scale,
    contentY: board.yMm - BLEED_PX * scale,
    contentWidth: fitBounds.width * scale,
    contentHeight: fitBounds.height * scale,
    fitBounds,
    scale,
  }
}

/** One page holding every board of the sheet, already laid out in page mm. */
export async function prepareEendraadSheetPage(
  pageId: string,
  sheet: EendraadSheetLayout,
  options: ExportOptions,
  context: ExportContext,
  helpers: {
    renderSvg: (scene: ExportScene) => Promise<string>
    getTitle: (panelLayout: BottomUpPanelLayout) => string
  },
): Promise<PreparedExportPage> {
  const page = getPageDimensions('landscape', 'A3')
  const doc = new DOMParser().parseFromString(`<svg xmlns="${SVG_NS}"/>`, 'image/svg+xml')
  const root = doc.documentElement
  const color = getThemeColors(options.theme).textColor
  const boards: EendraadSheetBoardScene[] = []
  for (const board of sheet.boards) {
    const { panelLayout } = board
    const diagramId = getPanelDiagramId(panelLayout)
    const placement = getSheetBoardPlacement(board, sheet.scale)
    const scene = await prepareEendraadScene(diagramId, 0, null, options, undefined, {
      project: context.project,
      panelLayout,
      wireSegments: context.eendraadWireSegments,
    })
    // Rendering consumes the board's artwork.
    const svg = await helpers.renderSvg({ ...scene, bounds: placement.fitBounds })
    appendTitle(doc, root, helpers.getTitle(panelLayout), board, color)
    appendBoard(doc, root, svg, placement)
    boards.push({ diagramId, circuitIds: panelLayout.circuits.map(({ circuit }) => circuit.id), placement })
  }
  return createSingleSceneExportPage({
    id: pageId,
    kind: 'eendraad',
    renderedTheme: options.theme,
    rootNode: new Konva.Group(),
    bounds: { x: 0, y: 0, width: page.width, height: page.height, space: 'scene' },
    preferredOrientation: 'landscape',
    pageMarginMm: sheet.marginMm,
    sitplanPlacement: {
      orientation: 'landscape',
      marginMm: sheet.marginMm,
      scale: 1,
      xMm: 0,
      yMm: 0,
      symbolMm: 0,
      infoBlockScale: sheet.infoBlockScale,
    },
    eendraadSheet: { svg: new XMLSerializer().serializeToString(doc), boards },
  })
}
