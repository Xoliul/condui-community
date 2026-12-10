/**
 * Text a clamp coil and its lead keep clear of: the text under or beside every endpoint
 * (a domotica module's name included), a protection's rating, and beside converters, solar panels
 * and batteries their specification lines, DC marks and metadata card. Estimated from the same
 * lines the one-wire symbols draw.
 */
import { getVisibleCertificationLabelParts } from '@/lib/certificationLabels'
import { getVisibleConversionLabelParts } from '@/lib/conversionLabels'
import { countSymbolLabelVisualLines } from '@/lib/symbolLabelMetrics'
import { measureSymbolLabelTextWidth } from '@/lib/symbolLabelTextWidth'
import { isSymbolLabelVisible } from '@/lib/symbolLabels'
import { getEndpointLabelExtents, type EndpointLabelExtents } from '@/lib/eendraad/endpointLabelFrameExtents'
import { protectionLikeLabelExtents } from '@/lib/eendraad/frameBounds'
import { DOMOTICA_BASE_HEIGHT } from '@/lib/domoticaLayout'
import { isSupplyMetadataCalloutDevice } from '@/lib/supplyMetadataCallout'
import type { Endpoint, ProtectionDevice, TrunkDevice } from '@/types/schema'
import type { LayoutNode } from './layoutTree'
import type { RouteRect } from './oneWireFreeRouting'

const SIDE_TEXT_SYMBOLS = new Set(['inverter', 'rectifier', 'dc_dc_converter', 'transformer', 'solar_panel', 'battery'])
const DC_MARK_SYMBOLS = new Set(['inverter', 'rectifier', 'dc_dc_converter'])
/** Matches the 8 px stacked labels drawn right of the symbol. */
const FONT_SIZE = 8
const LINE_HEIGHT = 10
const OFFSET_FROM_SYMBOL = 5
/** A DC mark around its centre: 4.5 px letters over an 8.25 px sign (`DomainMarker`). */
const DC_MARK = { left: 4.2, right: 4.2, above: 7.8, below: 4.2 }
const dcMark = (x: number, y: number): RouteRect => ({
  x: x - DC_MARK.left,
  y: y - DC_MARK.above,
  width: DC_MARK.left + DC_MARK.right,
  height: DC_MARK.above + DC_MARK.below,
})

function sideLines(device: Endpoint | TrunkDevice): string[] {
  const notes = (device.notes ?? '').trim()
  return [
    ...getVisibleConversionLabelParts(device).map((part) => part.text),
    ...getVisibleCertificationLabelParts(device).map((part) => part.text),
    ...(notes && isSymbolLabelVisible(device.symbolLabelDisplay, 'trunkDeviceNotes', true) ? [notes] : []),
  ].filter((line) => line.length > 0)
}

/**
 * `inSupply`: the node is on a supply rail. Its card is placed while drawing and is not known
 * here, and its marks follow the supply's mirroring, so only a laid-out card is returned.
 */
const toRect = (extents: EndpointLabelExtents | null): RouteRect[] =>
  extents ? [{ x: extents.left, y: extents.top, width: extents.right - extents.left, height: extents.bottom - extents.top }] : []

/** A domotica module's text hangs from its bottom input row, not its centre. */
function endpointTextY(node: LayoutNode, symbolId: string, horizontal: boolean): number {
  const { y, height } = node.bounds
  if (symbolId !== 'domotica') return (node.connectionAnchor ?? node.bounds).y
  return horizontal ? y + height / 2 : y + height / 2 - DOMOTICA_BASE_HEIGHT / 2
}

export function symbolTextRects(node: LayoutNode, inSupply = false): RouteRect[] {
  const visual = node.visual?.type === 'symbol' ? node.visual : undefined
  if (!visual || !node.domainRef) return []
  if (node.type === 'mcb' || node.type === 'rcd')
    return toRect(protectionLikeLabelExtents(node.domainRef as ProtectionDevice, node.bounds.x, node.bounds.y))
  if (node.type === 'endpoint' && !SIDE_TEXT_SYMBOLS.has(visual.symbolId)) {
    const { x } = node.connectionAnchor ?? node.bounds
    return toRect(getEndpointLabelExtents(node.domainRef as Endpoint, {
      x,
      y: endpointTextY(node, visual.symbolId, !!visual.horizontalDomotica),
      symbolSize: visual.symbolId === 'domotica' ? 30 : node.bounds.width,
      socketExtra: 0,
      isBranchEnd: visual.isEndpointAtBranchEnd ?? false,
      isSingleEndpointBranch: false,
    }))
  }
  if (!SIDE_TEXT_SYMBOLS.has(visual.symbolId)) return []
  if (node.type !== 'endpoint' && node.type !== 'trunkDevice') return []
  const device = node.domainRef as Endpoint | TrunkDevice
  const { width, height } = node.bounds
  const { x, y } = node.connectionAnchor ?? node.bounds
  const rects: RouteRect[] = []
  const callout = visual.metadataCallout
  if (callout) rects.push({ x: x + callout.x, y: y + callout.y, width: callout.width, height: callout.height })
  if (inSupply && node.type === 'trunkDevice' && isSupplyMetadataCalloutDevice(device as TrunkDevice)) return rects
  if (callout) {
    // The card holds the text.
  } else if (visual.suppressMetadataLabel) {
    // Another symbol draws the shared card.
  } else if (node.type === 'endpoint') {
    // An endpoint writes its text below itself, or right of a solar panel or battery at a branch end.
    const extents = getEndpointLabelExtents(device as Endpoint, {
      x,
      y,
      symbolSize: width,
      socketExtra: 0,
      isBranchEnd: visual.isEndpointAtBranchEnd ?? false,
      isSingleEndpointBranch: false,
    })
    rects.push(...toRect(extents))
  } else {
    const lines = sideLines(device)
    if (lines.length) {
      const textWidth = Math.max(...lines.map((line) => measureSymbolLabelTextWidth(line, 'Figtree', FONT_SIZE)))
      const textHeight = lines.reduce((total, line) => total + countSymbolLabelVisualLines(line), 0) * LINE_HEIGHT
      rects.push({ x: x + width / 2 + OFFSET_FROM_SYMBOL, y: y - textHeight / 2, width: textWidth, height: textHeight })
    }
  }
  if (node.type === 'trunkDevice' && DC_MARK_SYMBOLS.has(visual.symbolId)) {
    // Right of the symbol, and right of the wire above it (as `TrunkDeviceSymbol` places them).
    rects.push(dcMark(x + width / 2 + 6, y - 5.5))
    rects.push(dcMark(x + 7, y - height / 2 - 6))
  }
  return rects
}
