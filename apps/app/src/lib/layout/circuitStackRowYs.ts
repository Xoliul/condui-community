/**
 * Row heights of a circuit's single stack. The branch pass places its rows with `getStackBranchYs` and the
 * automatic column split (`circuitColumns.ts`) measures the same numbers, so what is planned is what is drawn.
 */
import type { Circuit, Endpoint, ProtectionDevice } from '@/types/schema'
import { getEndpointLayoutOffsets } from './bottomUpBranchWidths'
import { getDomoticaExtraRows } from './domoticaExtraRows'
import { DOMOTICA_NOTE_LINE_HEIGHT, getDomoticaNoteBounds } from '@/lib/eendraad/domoticaNotes'
import { getProtectionOneWireAnchorLineIndex, getProtectionOneWireLabelLines } from '@/lib/protectionLabels'
import { getVisibleConversionLabelParts, getVisibleEndpointNoteText } from '@/lib/conversionLabels'
import { getVisibleCertificationLabelParts } from '@/lib/certificationLabels'
import { countSymbolLabelVisualLines } from '@/lib/symbolLabelMetrics'
import { CIRCUIT_CONVERTER_OUTPUT_ROW_SPACING, getCircuitConverterDcConnectionCount, supportsCircuitConverterDcConnections } from './circuitConverterGeometry'
import { getTrunkDeviceVerticalPaintHeight, TRUNK_DEVICE_BRANCH_CLEARANCE } from './trunkDeviceSpacing'
import { getBranchConverterMetadataCalloutHeight } from './circuitConverterMetadataCallouts'
import { getControlButtonAnnotationBounds } from '@/lib/eendraad/controlButtonLabels'
import { getTrunkDeviceStem } from '@/lib/eendraad/trunkDeviceStems'

export const ENDPOINT_LABEL_LINE_HEIGHT = 10
export const ENDPOINT_LABEL_FIXED_VERTICAL_CLEARANCE = 25
export const BRANCH_METADATA_CARD_GAP = 28
// The placement solver keeps a 6px callout clearance around a 4px symbol
// obstacle rectangle. Add one pixel so the inclusive rectangle intersection
// test does not treat a just-touching border as a collision.
export const BRANCH_METADATA_COLLISION_CLEARANCE = 11

function endpointUsesRightSideLabel(endpoint: Circuit['endpoints'][number], isBranchEnd: boolean) {
  return (
    isBranchEnd &&
    (endpoint.symbol === 'solar_panel' || endpoint.symbol === 'battery' || endpoint.symbol === 'ev')
  )
}

export function getBranchBottomLabelHeight(branchEndpoints: Circuit['endpoints']): number {
  let maximumVisualLines = 0

  branchEndpoints.forEach((endpoint, index) => {
    // Domotica notes use their actual bottom-row paint extent below.
    if (endpoint.symbol === 'domotica') return
    if (endpointUsesRightSideLabel(endpoint, index === branchEndpoints.length - 1)) return

    const texts = [
      ...getVisibleConversionLabelParts(endpoint).map((part) => part.text),
      ...getVisibleCertificationLabelParts(endpoint).map((part) => part.text),
      getVisibleEndpointNoteText(endpoint),
    ].filter((text) => text.length > 0)
    const visualLines = texts.reduce((total, text) => total + countSymbolLabelVisualLines(text), 0)
    maximumVisualLines = Math.max(maximumVisualLines, visualLines)
  })

  return maximumVisualLines * ENDPOINT_LABEL_LINE_HEIGHT
}

export function getDomoticaBranchBottomExtent(endpoints: Endpoint[], symbolSize: number): number {
  const offsets = getEndpointLayoutOffsets(endpoints, 20, 30, 0, symbolSize)
  return endpoints.reduce((bottom, endpoint, index) => {
    const offset = offsets[index]!
    const note = getDomoticaNoteBounds(endpoint, offset.x, offset.y, 0, endpoints)
    const buttonAnnotation = getControlButtonAnnotationBounds(endpoint, offset.x, offset.y, 0)
    return Math.max(bottom, note?.bottom ?? bottom, buttonAnnotation?.bottom ?? bottom)
  }, symbolSize / 2)
}

/** Extra branch lift for long notes, separate from the normal note-collision reserve. */
export function getDomoticaBranchLongNoteLift(endpoints: Endpoint[], symbolSize: number): number {
  const offsets = getEndpointLayoutOffsets(endpoints, 20, 30, 0, symbolSize)
  return endpoints.reduce((lift, endpoint, index) => {
    const offset = offsets[index]!
    const note = getDomoticaNoteBounds(endpoint, offset.x, offset.y, 0, endpoints)
    if (!note) return lift
    const extraLines = Math.max(
      0,
      countSymbolLabelVisualLines(getVisibleEndpointNoteText(endpoint)) - 2,
    )
    return Math.max(lift, extraLines * DOMOTICA_NOTE_LINE_HEIGHT)
  }, 0)
}

export function getFirstBranchObstacleHalfHeight(circuit: Circuit, protection: ProtectionDevice | null | undefined, symbolSize: number): number {
  const device = circuit.trunkDevices?.filter((device) => device.trunkPosition === 0 && getTrunkDeviceStem(device) === 0 &&
    device.type !== 'dc_bus' && !device.converterDcConnection).at(-1)
  if (device) return getTrunkDeviceVerticalPaintHeight(device, symbolSize) / 2
  if (!protection) return symbolSize / 2
  const lines = getProtectionOneWireLabelLines(protection)
  const position = protection.symbolLabelDisplay?.position ?? 'right'
  const labelTop = position === 'top'
    ? symbolSize / 2 + 5 + lines.reduce((height, line) => height + countSymbolLabelVisualLines(line.text) * 12, 0)
    : position === 'bottom'
      ? 0
      : getProtectionOneWireAnchorLineIndex(lines) * 12 + 6
  return Math.max(symbolSize / 2, labelTop)
}

export interface StackRowConstants {
  SYMBOL_SIZE: number
  BRANCH_START_OFFSET: number
  ENDPOINT_BRANCH_SPACING: number
  TRUNK_DEVICE_SPACING: number
  DOMOTICA_OUTPUT_SPACING: number
}

/**
 * Y of every row of a circuit's single stack, in drawing order, as the branch pass places them: one row spacing
 * apart, raised for bottom labels, notes, a device between rows, converter cards and long domotica notes. The
 * column split reads the same numbers, so a column's planned height is the height it is drawn at.
 */
export function getStackBranchYs(
  circuit: Circuit,
  endpointBranches: readonly Endpoint[][],
  firstBranchY: number,
  nestedBranchGroupOffset: number,
  constants: StackRowConstants,
  protection?: ProtectionDevice | null
): number[] {
  const ys: number[] = []
  let domoticaVerticalReserve = 0
  let labelVerticalReserve = 0
  let metadataVerticalReserve = 0
  endpointBranches.forEach((branchEndpoints, branchIndex) => {
    const trunkDevicesBetween = (circuit.trunkDevices || []).filter(
      (d) => d.trunkPosition > 0 && d.trunkPosition <= branchIndex
    )
    const interBranchTrunkDeviceOffset =
      trunkDevicesBetween.length * constants.TRUNK_DEVICE_SPACING +
      trunkDevicesBetween.reduce(
        (reserve, device) =>
          reserve +
          (supportsCircuitConverterDcConnections(device)
            ? Math.max(0, getCircuitConverterDcConnectionCount(device) - 2) *
              CIRCUIT_CONVERTER_OUTPUT_ROW_SPACING
            : 0),
        0
      )
    const availableLabelHeight =
      (branchIndex === 0 ? constants.BRANCH_START_OFFSET : constants.ENDPOINT_BRANCH_SPACING) -
      ENDPOINT_LABEL_FIXED_VERTICAL_CLEARANCE
    labelVerticalReserve += Math.max(
      0,
      getBranchBottomLabelHeight(branchEndpoints) - availableLabelHeight
    )
    let branchY =
      firstBranchY -
      branchIndex * constants.ENDPOINT_BRANCH_SPACING -
      interBranchTrunkDeviceOffset -
      domoticaVerticalReserve -
      labelVerticalReserve -
      metadataVerticalReserve -
      nestedBranchGroupOffset

    // Bottom notes grow toward the preceding branch/protection. Raise this row
    // until both painted blocks have a clear gap.
    const previousY = ys.at(-1)
    const previousEndpoints = endpointBranches[branchIndex - 1]
    const bottomExtent = getDomoticaBranchBottomExtent(branchEndpoints, constants.SYMBOL_SIZE)
    if (bottomExtent > constants.SYMBOL_SIZE / 2) {
      const precedingTop = previousY !== undefined && previousEndpoints
        ? previousY - getDomoticaExtraRows(previousEndpoints) * constants.DOMOTICA_OUTPUT_SPACING
        : firstBranchY + constants.BRANCH_START_OFFSET
      const precedingHalfHeight = previousY !== undefined ? constants.SYMBOL_SIZE / 2 :
        getFirstBranchObstacleHalfHeight(circuit, protection, constants.SYMBOL_SIZE)
      const requiredGap = bottomExtent + precedingHalfHeight + TRUNK_DEVICE_BRANCH_CLEARANCE
      const additionalReserve = Math.max(0, requiredGap - (precedingTop - branchY))
      metadataVerticalReserve += additionalReserve
      branchY -= additionalReserve
    }
    if (previousY !== undefined && previousEndpoints) {
      const gapDevices = (circuit.trunkDevices ?? []).filter((device) =>
        device.trunkPosition === branchIndex && !device.converterDcConnection)
      if (gapDevices.length > 0) {
        const requiredGap = getDomoticaExtraRows(previousEndpoints) * constants.DOMOTICA_OUTPUT_SPACING +
          constants.SYMBOL_SIZE / 2 + bottomExtent +
          gapDevices.reduce((height, device) => height + getTrunkDeviceVerticalPaintHeight(device, constants.SYMBOL_SIZE), 0) +
          TRUNK_DEVICE_BRANCH_CLEARANCE * (gapDevices.length + 1)
        const additionalReserve = Math.max(0, requiredGap - (previousY - branchY))
        metadataVerticalReserve += additionalReserve
        branchY -= additionalReserve
      }
      // Detached converter cards occupy the band above the preceding branch.
      const previousCardHeight = Math.max(
        ...previousEndpoints.map(getBranchConverterMetadataCalloutHeight),
        0
      )
      if (previousCardHeight > 0) {
        const requiredBranchGap =
          previousCardHeight +
          BRANCH_METADATA_CARD_GAP +
          constants.SYMBOL_SIZE / 2 +
          BRANCH_METADATA_COLLISION_CLEARANCE
        const actualBranchGap = previousY - branchY
        const additionalReserve = Math.max(0, requiredBranchGap - actualBranchGap)
        if (additionalReserve > 0) {
          metadataVerticalReserve += additionalReserve
          branchY -= additionalReserve
        }
      }
    }

    const longNoteLift = getDomoticaBranchLongNoteLift(branchEndpoints, constants.SYMBOL_SIZE)
    if (longNoteLift > 0) {
      metadataVerticalReserve += longNoteLift
      branchY -= longNoteLift
    }
    ys.push(branchY)
    domoticaVerticalReserve += getDomoticaExtraRows(branchEndpoints) * constants.DOMOTICA_OUTPUT_SPACING
  })
  return ys
}
