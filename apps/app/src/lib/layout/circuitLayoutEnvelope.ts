import { circuitHasRootStems } from '@/lib/wires/riserStems'
import { getBranchParentEndpointId, isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import { isRiserConverterDevice } from '@/lib/eendraad/oneWireRiserDevices'
import { getTrunkDeviceStem, isConverterOutputDevice } from '@/lib/eendraad/trunkDeviceStems'
import { getOneWireSocketExtraWidth } from '@/lib/canvas/symbolGeometry'
import { getParkedCoilsReach } from './clampParkedCoils'
import { layoutCircuitForkBranches } from './circuitForkBranches'
import { getConverterOutputDevices } from '@/lib/eendraad/converterOutputDevices'
import { getVisibleCertificationLabelParts } from '@/lib/certificationLabels'
import { getVisibleConversionLabelParts, getVisibleEndpointNoteText } from '@/lib/conversionLabels'
import { getProtectionOneWireLabelLines } from '@/lib/protectionLabels'
import { measureSymbolLabelTextWidth } from '@/lib/symbolLabelTextWidth'
import { isSymbolLabelVisible } from '@/lib/symbolLabels'
import type { Circuit, Endpoint, ProtectionDevice, TrunkDevice } from '@/types/schema'
import { getEndpointMultiplier } from '@/utils/endpointMultipliers'
import { getSupplyDeviceMultiplier } from '@/lib/supplyAssembly/inverterMultipliers'
import { getMultiplierBadgeWidth } from '@/lib/eendraad/multiplierBadgeGeometry'
import { DOMOTICA_BOX_WIDTH, DOMOTICA_CHILD_LABEL_GAP } from '@/lib/domoticaLayout'
import { getDomoticaRowDisplayLabel } from '@/lib/eendraad/domoticaRowLabel'
import { getDomoticaBusRowLabelMetrics } from '@/lib/eendraad/domoticaBusRowLabel'
import {
  isChildOfDrawnHorizontalDomotica,
  isDrawnHorizontalDomotica,
} from './domoticaHorizontalGeometry'
import { getHorizontalDomoticaModuleGeometry } from './domoticaHorizontalColumns'
import {
  getHorizontalDomoticaOutputLabels,
  measureHorizontalDomoticaOutputLabel,
} from './horizontalDomoticaOutputLabels'
import { getControlButtonAnnotationBounds, getControlButtonLabelLayout } from '@/lib/eendraad/controlButtonLabels'
import {
  getEndpointNoteMinimumLeftX,
} from '@/lib/eendraad/endpointNoteLabelCollision'
import {
  calculateBranchWidth,
  getEndpointLayoutXOffsets,
  getEndpointXOffsets,
} from './bottomUpBranchWidths'
import { getCircuitBranches } from './endpointChains'
import { measureCircuitColumnOffsets, planCircuitColumns } from './circuitColumns'
import { getScopedConductorColourLeft } from './conductorColourSpacing'
import { planCircuitRuns, usesForkRowLayout, type CircuitRunPlan } from './circuitRunPlan'
import { getCircuitNotesPaintBounds } from './circuitNoteMetrics'
import {
  getCircuitConverterPortOffset,
  getCircuitConverterOutputPitch,
  getCircuitConverterOutputChainXs,
  CIRCUIT_CONVERTER_OUTPUT_BRANCH_LEAD,
  getCircuitConverterDcConnectionCount,
  getCircuitConverterPrimaryBranch,
  getCircuitConverterPrimaryEndpointIds,
  isCircuitConverterDcChild,
  supportsCircuitConverterDcConnections,
} from './circuitConverterGeometry'
import {
  getCircuitConverterMetadataCallouts,
  getBranchConverterMetadataCallouts,
  getBranchConverterMetadataCalloutHeight,
  type CircuitConverterMetadataCallout,
} from './circuitConverterMetadataCallouts'

export interface HorizontalEnvelope {
  /** Painted extent left of the circuit trunk anchor. */
  left: number
  /** Painted extent right of the circuit trunk anchor. */
  right: number
}

export interface CircuitLayoutEnvelope extends HorizontalEnvelope {
  /** Child trunk offsets relative to this circuit's trunk, in secondary-bus order. */
  nestedAnchorOffsets: Map<string, number>
  /** Riser x of each column of a multi-column circuit, from the circuit anchor (column 0 = 0). */
  columnAnchorOffsets?: number[]
}

export interface CircuitEnvelopeConfig {
  symbolSize: number
  protectionWidth: number
  branchLeadIn: number
  endpointSpacing: number
  applianceAfterSocketGap: number
  endpointBranchSpacing: number
  protectionLabelOffset: number
  spdProtectionLabelOffset: number
  protectionTechnicalLabelOffset: number
  secondaryBusPanelColumnWidth: number
  /** Optional painted width needed by a linked secondary-panel label. */
  secondaryBusPanelLabelWidth?: (
    protection: ProtectionDevice | undefined,
    circuit: Circuit
  ) => number
  secondaryBusExtension: number
  dcBusMinWidth: number
  dcBusBranchLeadIn: number
  dcBusBranchMinSpacing: number
  dcBusBranchLabelGap: number
  nestedGutter: number
  circuitNotesOrientation: 'horizontal' | 'vertical'
}

const ENDPOINT_LABEL_FONT_SIZE = 8
const PROTECTION_LABEL_FONT_SIZE = 11
const PROTECTION_TECHNICAL_LABEL_FONT_SIZE = 10
const TRUNK_DEVICE_LABEL_FONT_SIZE = 10
const LABEL_OFFSET_FROM_SYMBOL = 5
const BRANCH_LABEL_RIGHT_OFFSET = 20
const LABEL_SAFETY = 2
/** Half of the horizontal domotica outline stroke (the outline is 1 unit wide). */
const HORIZONTAL_DOMOTICA_STROKE_REACH = 1
const CIRCUIT_LABEL_MAX_WIDTH = 220
const LABEL_FONT_FAMILY = 'Figtree'

function estimateTextWidth(text: string, fontSize: number): number {
  return measureSymbolLabelTextWidth(text, LABEL_FONT_FAMILY, fontSize)
}

function estimateCircuitLabelWidth(text: string): number {
  return Math.min(CIRCUIT_LABEL_MAX_WIDTH, estimateTextWidth(text, PROTECTION_LABEL_FONT_SIZE))
}

function unionEnvelope(
  envelope: HorizontalEnvelope,
  left: number,
  right: number
): HorizontalEnvelope {
  return {
    left: Math.min(envelope.left, left),
    right: Math.max(envelope.right, right),
  }
}

function getProtectionOwnEnvelope(
  circuit: Circuit,
  protection: ProtectionDevice | undefined,
  config: CircuitEnvelopeConfig
): HorizontalEnvelope {
  const halfSymbol = Math.max(config.symbolSize, config.protectionWidth) / 2
  let envelope: HorizontalEnvelope = { left: -halfSymbol, right: halfSymbol }

  if (protection && circuit.eendraadLetterVisible !== false) {
    const label = (protection.label ?? '').trim()
    if (label) {
      const right =
        protection.type === 'SPD' ? config.spdProtectionLabelOffset : config.protectionLabelOffset
      envelope = unionEnvelope(
        envelope,
        right - estimateCircuitLabelWidth(label) - LABEL_SAFETY,
        right
      )
    }
  }

  if (protection) {
    const technicalLines = getProtectionOneWireLabelLines(protection).map((line) => line.text)
    const technicalWidth = Math.max(
      0,
      ...technicalLines.map((line) => estimateTextWidth(line, PROTECTION_TECHNICAL_LABEL_FONT_SIZE))
    )
    if (technicalWidth > 0) {
      envelope = unionEnvelope(
        envelope,
        envelope.left,
        config.symbolSize / 2 + config.protectionTechnicalLabelOffset + technicalWidth
      )
    }
  }

  // A linked panel symbol can be one of several children on a parent
  // secondary bus (for example after its protection is removed and its feeder
  // is retained). Reserve the label on that child itself so the next nested
  // bus is packed after the painted text, not merely after the panel-column
  // fallback used when the attachment belongs to the parent circuit.
  const panelLabelWidth = protection?.subPanelId
    ? (config.secondaryBusPanelLabelWidth?.(protection, circuit) ?? 0)
    : 0
  if (panelLabelWidth > 0) {
    envelope = unionEnvelope(envelope, envelope.left, panelLabelWidth)
  }

  return envelope
}

function getEndpointLabelLines(endpoint: Endpoint): string[] {
  return [
    ...getVisibleConversionLabelParts(endpoint).map((part) => part.text),
    ...getVisibleCertificationLabelParts(endpoint).map((part) => part.text),
    getVisibleEndpointNoteText(endpoint),
  ].filter((line) => line.length > 0)
}

function getEndpointEnvelope(
  endpoint: Endpoint,
  anchorX: number,
  isBranchEnd: boolean,
  symbolSize: number,
  includeInlineMetadata = true,
  bottomLabelMinimumLeftX?: number
): HorizontalEnvelope {
  const halfSymbol = symbolSize / 2
  const socketExtra =
    endpoint.type === 'socket'
      ? getOneWireSocketExtraWidth(Math.max(1, endpoint.socketProps?.socketCount ?? 1))
      : 0
  const groupCenterX = anchorX + socketExtra / 2
  let envelope: HorizontalEnvelope = {
    left: anchorX - halfSymbol,
    right: anchorX + Math.max(halfSymbol + socketExtra, getParkedCoilsReach(endpoint)),
  }

  const multiplier = getEndpointMultiplier(endpoint)
  if (multiplier > 1) {
    const multiplierWidth = getMultiplierBadgeWidth(multiplier)
    envelope = unionEnvelope(
      envelope,
      groupCenterX + halfSymbol + socketExtra - multiplierWidth / 2,
      groupCenterX + halfSymbol + socketExtra + multiplierWidth / 2
    )
  }

  if (!includeInlineMetadata) return envelope

  const buttonAnnotation = getControlButtonAnnotationBounds(endpoint, anchorX, 0, 0)
  if (buttonAnnotation) envelope = unionEnvelope(envelope, buttonAnnotation.left, buttonAnnotation.right)

  const labelLines = getEndpointLabelLines(endpoint)

  const usesRightLabel =
    isBranchEnd &&
    (endpoint.symbol === 'solar_panel' || endpoint.symbol === 'battery' || endpoint.symbol === 'ev')
  if (usesRightLabel) {
    const labelWidth = Math.max(
      0,
      ...labelLines.map((line) => estimateTextWidth(line, ENDPOINT_LABEL_FONT_SIZE))
    )
    if (labelWidth === 0) return envelope
    const labelLeft = groupCenterX + halfSymbol + LABEL_OFFSET_FROM_SYMBOL
    return unionEnvelope(envelope, labelLeft, labelLeft + labelWidth)
  }

  const socketLabelOffset = socketExtra / 2
  for (const line of labelLines) {
    const lineWidth = estimateTextWidth(line, ENDPOINT_LABEL_FONT_SIZE)
    const lineLeft =
      bottomLabelMinimumLeftX == null
        ? groupCenterX - lineWidth / 2
        : anchorX + Math.max(socketLabelOffset - lineWidth / 2, bottomLabelMinimumLeftX)
    envelope = unionEnvelope(envelope, lineLeft, lineLeft + lineWidth)
  }
  return envelope
}

function getBranchLabel(circuit: Circuit, branchIndex: number, endpoints: Endpoint[]): string {
  const stored = circuit.branches?.[branchIndex]?.label?.trim()
  if (stored) return stored
  return endpoints.find((endpoint) => endpoint.label?.trim())?.label?.trim() ?? ''
}

export interface DcBusBranchHorizontalLayout {
  branchId: string
  /** Branch center offset from the DC bus connection anchor. */
  offset: number
  /** Painted horizontal envelope relative to the branch center. */
  left: number
  right: number
}

/**
 * Pack ordinary DC-bus branches from their painted horizontal envelopes.
 *
 * A DC-bus branch is vertical, so every endpoint in one branch shares the
 * same X coordinate. The old layout advanced that coordinate by a fixed
 * endpoint spacing, which made endpoint metadata collide as soon as one
 * branch had wider text than its neighbour. Keep the spacing rules in the
 * envelope module so the scene graph and panel-frame calculations use the
 * exact same geometry.
 */
export function getDcBusBranchHorizontalLayouts(
  circuit: Circuit,
  dcBusId: string,
  config: CircuitEnvelopeConfig
): DcBusBranchHorizontalLayout[] {
  const endpointById = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const nestedConverterIds = new Set(
    (circuit.branches ?? []).flatMap((branch) =>
      (branch.branchDevices ?? []).flatMap((device) =>
        supportsCircuitConverterDcConnections(device) ? [device.id] : []
      )
    )
  )
  let previous: DcBusBranchHorizontalLayout | null = null

  return (circuit.branches ?? [])
    .filter((branch) => branch.dcBusId === dcBusId)
    .filter(
      (branch) =>
        branch.endpointIds.some((endpointId) => {
          const endpoint = endpointById.get(endpointId)
          return (
            endpoint &&
            !(
              endpoint.converterDcConnection &&
              nestedConverterIds.has(endpoint.converterDcConnection.converterId)
            )
          )
        }) ||
        (branch.branchDevices ?? []).some(
          (device) =>
            !(
              device.converterDcConnection &&
              nestedConverterIds.has(device.converterDcConnection.converterId)
            )
        )
    )
    .map((branch) => {
      const endpoints = branch.endpointIds.flatMap((endpointId) => {
        const endpoint = endpointById.get(endpointId)
        return endpoint &&
          !(
            endpoint.converterDcConnection &&
            nestedConverterIds.has(endpoint.converterDcConnection.converterId)
          )
          ? [endpoint]
          : []
      })
      const halfSymbol = config.symbolSize / 2
      let bounds: HorizontalEnvelope = { left: -halfSymbol, right: halfSymbol }

      endpoints.forEach((endpoint, endpointIndex) => {
        const endpointEnvelope = getEndpointEnvelope(
          endpoint,
          0,
          endpointIndex === endpoints.length - 1,
          config.symbolSize
        )
        bounds = unionEnvelope(bounds, endpointEnvelope.left, endpointEnvelope.right)
      })

      // Branch-local DC devices are painted on the same vertical tap as the
      // endpoints. Their labels can be wider than the endpoint metadata, so
      // include the exact trunk-device envelope in the same horizontal packing
      // calculation used by the bus and frame layout.
      for (const device of branch.branchDevices ?? []) {
        if (
          device.converterDcConnection &&
          nestedConverterIds.has(device.converterDcConnection.converterId)
        )
          continue
        const deviceEnvelope = getTrunkDeviceEnvelope(device, config)
        bounds = unionEnvelope(bounds, deviceEnvelope.left, deviceEnvelope.right)
        if (nestedConverterIds.has(device.id)) {
          const metadataCallouts = getCircuitConverterMetadataCallouts({
            circuit,
            device,
            anchor: { x: 0, y: 0 },
            symbolSize: config.symbolSize,
            endpointSpacing: config.endpointSpacing,
            applianceAfterSocketGap: config.applianceAfterSocketGap,
          })
          const childrenEnvelope = getConverterDcChildrenEnvelope(
            circuit,
            device,
            config,
            metadataCallouts
          )
          if (childrenEnvelope) {
            bounds = unionEnvelope(bounds, childrenEnvelope.left, childrenEnvelope.right)
          }
        }
      }

      const branchLabel =
        branch.label?.trim() || endpoints.find((endpoint) => endpoint.label?.trim())?.label?.trim()
      if (branchLabel) {
        const labelRight = -BRANCH_LABEL_RIGHT_OFFSET
        bounds = unionEnvelope(
          bounds,
          labelRight - estimateCircuitLabelWidth(branchLabel) - LABEL_SAFETY,
          labelRight
        )
      }

      const offset = previous
        ? previous.offset +
          Math.max(
            config.dcBusBranchMinSpacing,
            previous.right - bounds.left + config.dcBusBranchLabelGap
          )
        : 0
      const layout: DcBusBranchHorizontalLayout = {
        branchId: branch.id,
        offset,
        left: bounds.left,
        right: bounds.right,
      }
      previous = layout
      return layout
    })
}

function getDcBusBranchEnvelope(
  circuit: Circuit,
  dcBusId: string,
  config: CircuitEnvelopeConfig
): HorizontalEnvelope | null {
  const layouts = getDcBusBranchHorizontalLayouts(circuit, dcBusId, config)
  if (layouts.length === 0) return null

  return layouts.reduce<HorizontalEnvelope>(
    (envelope, layout) =>
      unionEnvelope(envelope, layout.offset + layout.left, layout.offset + layout.right),
    { left: layouts[0]!.offset + layouts[0]!.left, right: layouts[0]!.offset + layouts[0]!.right }
  )
}

/** Extent of each run around its own riser: the union of its root subtrees (roots and legs). */
/** The devices of each riser (meters, a converter with its DC outputs and card) around that riser's own x. */
function getStemDeviceExtents(circuit: Circuit, config: CircuitEnvelopeConfig): Map<number, HorizontalEnvelope> {
  const result = new Map<number, HorizontalEnvelope>()
  if (!circuitHasRootStems(circuit)) return result
  for (const device of circuit.trunkDevices ?? []) {
    const stem = getTrunkDeviceStem(device)
    if ((stem <= 0 && !isRiserConverterDevice(device) && device.riserStem !== 0) || isConverterOutputDevice(device)) continue // the trunk's own converter is drawn at the same height as the risers' and needs its width beside them
    const callouts = supportsCircuitConverterDcConnections(device)
      ? getCircuitConverterMetadataCallouts({ circuit, device, anchor: { x: 0, y: 0 }, symbolSize: config.symbolSize,
        endpointSpacing: config.endpointSpacing, applianceAfterSocketGap: config.applianceAfterSocketGap })
      : new Map<string, CircuitConverterMetadataCallout>()
    let extent = getTrunkDeviceEnvelope(device, config, !callouts.has(device.id))
    const children = getConverterDcChildrenEnvelope(circuit, device, config, callouts)
    if (children) extent = unionEnvelope(extent, children.left, children.right)
    const known = result.get(stem)
    result.set(stem, known ? unionEnvelope(known, extent.left, extent.right) : extent)
  }
  return result
}

function getRunExtents(circuit: Circuit, plan: CircuitRunPlan, rows: readonly HorizontalEnvelope[], stemDevices: ReadonlyMap<number, HorizontalEnvelope> = new Map()): HorizontalEnvelope[] {
  const branches = circuit.branches ?? []
  const owner = new Map(branches.flatMap((branch) => branch.endpointIds.map((id) => [id, branch] as const)))
  const rootOf = (branch: (typeof branches)[number]): string => {
    const seen = new Set<string>()
    let cursor = branch
    while (!isOneWireRootRow(cursor) && !seen.has(cursor.id)) {
      seen.add(cursor.id)
      const parent = owner.get(getBranchParentEndpointId(cursor)!)
      if (!parent) break
      cursor = parent
    }
    return cursor.id
  }
  const rootIndex = new Map(plan.rootIds.map((id, index) => [id, index]))
  return plan.runs.map((run) => {
    let extent: HorizontalEnvelope = { left: 0, right: 0 }
    branches.forEach((branch, index) => {
      const root = rootIndex.get(rootOf(branch))
      if (root != null && root >= run.firstRoot && root < run.firstRoot + run.rootCount) extent = unionEnvelope(extent, rows[index]!.left, rows[index]!.right)
    })
    const devices = run.kind === 'riser' || (run.stem === 0 && run.column === 0) ? stemDevices.get(run.stem) : undefined
    return devices ? unionEnvelope(extent, devices.left, devices.right) : extent
  })
}

function getBranchesEnvelope(
  circuit: Circuit,
  config: CircuitEnvelopeConfig,
  /** Receives each row's extent around its own riser, for the column measure. */
  rowEnvelopes?: HorizontalEnvelope[],
  runOptions: { protection?: ProtectionDevice | null; circuitMap?: ReadonlyMap<string, Circuit> } = {}
): HorizontalEnvelope {
  const forkRows = usesForkRowLayout(circuit, runOptions) ? layoutCircuitForkBranches(circuit, 0, 0, 0, {
    branchLeadIn: config.branchLeadIn, endpointSpacing: config.endpointSpacing,
    applianceAfterSocketGap: config.applianceAfterSocketGap, rowSpacing: config.endpointBranchSpacing, trunkDeviceSpacing: 0,
  }) : []
  let envelope: HorizontalEnvelope = { left: 0, right: 0 }
  const primaryEndpointIds = getCircuitConverterPrimaryEndpointIds(circuit)
  // With risers every stored row keeps its envelope (the column measure needs one per row); the output rows of a stem's converter are measured with the converter.
  const branches = getCircuitBranches(circuit).filter(
    (endpoints) =>
      circuitHasRootStems(circuit) || !endpoints.some(
        (endpoint) => isCircuitConverterDcChild(endpoint) || primaryEndpointIds.has(endpoint.id)
      )
  )

  const branchMetadataTargets: Array<{
    endpoint: Endpoint
    position: { x: number; y: number }
  }> = []
  const branchMetadataSegments: Array<{
    startPoint: { x: number; y: number }
    endPoint: { x: number; y: number }
  }> = []
  const branchMetadataYs: number[] = []
  let metadataVerticalReserve = 0

  branches.forEach((endpoints, branchIndex) => {
    const forkRow = forkRows.find((row) => row.storedBranchId === circuit.branches?.[branchIndex]?.id)
    const forkX = forkRow?.branchX ?? 0
    let branchY = -branchIndex * config.endpointBranchSpacing - metadataVerticalReserve
    const previousBranchY = branchMetadataYs.at(-1)
    const previousCardHeight = Math.max(
      ...(branches[branchIndex - 1]?.map(getBranchConverterMetadataCalloutHeight) ?? []),
      0
    )
    if (previousBranchY != null && previousCardHeight > 0) {
      const requiredBranchGap = previousCardHeight + 28 + config.symbolSize / 2 + 11
      const additionalReserve = Math.max(0, requiredBranchGap - (previousBranchY - branchY))
      metadataVerticalReserve += additionalReserve
      branchY -= additionalReserve
    }
    branchMetadataYs.push(branchY)
    let rowEnvelope: HorizontalEnvelope = { left: 0, right: 0 }
    const addToRow = (left: number, right: number) => {
      envelope = unionEnvelope(envelope, left, right)
      rowEnvelope = unionEnvelope(rowEnvelope, left, right)
    }
    const branchWidth = calculateBranchWidth(
      endpoints,
      config.branchLeadIn,
      config.endpointSpacing,
      config.applianceAfterSocketGap
    )
    addToRow(forkX, forkX + (forkRow?.branchWidth ?? branchWidth))

    const offsets = (forkRow?.endpointXOffsets ?? getEndpointLayoutXOffsets(
      endpoints,
      config.branchLeadIn,
      config.endpointSpacing,
      config.applianceAfterSocketGap
    )).map((x) => x + forkX)
    const bottomNoteEndpointIndexes = new Set(
      endpoints.flatMap((endpoint, endpointIndex) => {
        const isRightLabel =
          endpointIndex === endpoints.length - 1 &&
          (endpoint.symbol === 'solar_panel' ||
            endpoint.symbol === 'battery' ||
            endpoint.symbol === 'ev')
        return endpoint.symbol !== 'domotica' && !isRightLabel && (getVisibleEndpointNoteText(endpoint) || getControlButtonLabelLayout(endpoint)) ? [endpointIndex] : []
      })
    )
    endpoints.forEach((endpoint, endpointIndex) => {
      const anchorX = offsets[endpointIndex] ?? config.branchLeadIn
      const endpointEnvelope = getEndpointEnvelope(
        endpoint,
        anchorX,
        endpointIndex === endpoints.length - 1,
        config.symbolSize,
        true,
        endpoint.symbol === 'domotica' || (endpoints.length === 1 && endpoint.type !== 'switch')
          ? getEndpointNoteMinimumLeftX(anchorX, 0)
          : bottomNoteEndpointIndexes.has(endpointIndex)
            ? getEndpointNoteMinimumLeftX(anchorX, 0)
            : undefined,
      )
      addToRow(endpointEnvelope.left, endpointEnvelope.right)
      if (isDrawnHorizontalDomotica(endpoint, endpoints)) {
        const body = getHorizontalDomoticaModuleGeometry(endpoint, { x: anchorX, y: 0 }, endpoints)
        // Half the outline stroke each side, plus the output number labels, which stand right of
        // their wire and overhang the last column. A page cut on this envelope never clips either.
        addToRow(
          body.left - HORIZONTAL_DOMOTICA_STROKE_REACH,
          body.right + HORIZONTAL_DOMOTICA_STROKE_REACH
        )
        for (const outputLabel of getHorizontalDomoticaOutputLabels(
          endpoint,
          endpoints,
          { x: anchorX, y: 0 },
          circuit.code
        )) {
          addToRow(
            outputLabel.x,
            outputLabel.x + measureHorizontalDomoticaOutputLabel(outputLabel) + LABEL_SAFETY
          )
        }
      }

      const domoticaRef = endpoint.domoticaChildProps
      const label = getDomoticaRowDisplayLabel(endpoint)
      if (domoticaRef && label && !isChildOfDrawnHorizontalDomotica(endpoint, endpoints)) {
        const hasRowEndpointToRight = endpoints.some((candidate, candidateIndex) => {
          const candidateRef = candidate.domoticaChildProps
          return (
            candidateRef?.parentEndpointId === domoticaRef.parentEndpointId &&
            candidateRef.outputGroup === domoticaRef.outputGroup &&
            candidateRef.outputIndex === domoticaRef.outputIndex &&
            (offsets[candidateIndex] ?? config.branchLeadIn) > anchorX
          )
        })
        if (!hasRowEndpointToRight) {
          const labelLeft =
            endpoint.symbol === 'domotica'
              ? anchorX - DOMOTICA_BOX_WIDTH / 2
              : anchorX + config.symbolSize / 2 + DOMOTICA_CHILD_LABEL_GAP
          addToRow(
            labelLeft,
            labelLeft + (getDomoticaBusRowLabelMetrics(endpoint)?.width ?? estimateCircuitLabelWidth(label) + LABEL_SAFETY)
          )
        }
      }
    })

    branchMetadataTargets.push(
      ...endpoints.map((endpoint, endpointIndex) => ({
        endpoint,
        position: { x: offsets[endpointIndex] ?? config.branchLeadIn, y: branchY },
      }))
    )
    branchMetadataSegments.push({
      startPoint: { x: 0, y: branchY },
      endPoint: { x: branchWidth, y: branchY },
    })

    const branchLabel = getBranchLabel(circuit, branchIndex, endpoints)
    if (branchLabel) {
      const labelRight = -BRANCH_LABEL_RIGHT_OFFSET
      addToRow(labelRight - estimateCircuitLabelWidth(branchLabel) - LABEL_SAFETY, labelRight)
    }
    rowEnvelopes?.push(rowEnvelope)
  })

  if (branchMetadataTargets.length > 0) {
    const branchYs = branchMetadataTargets.map(({ position }) => position.y)
    branchMetadataSegments.push({
      startPoint: { x: 0, y: Math.min(...branchYs) },
      endPoint: { x: 0, y: Math.max(...branchYs) },
    })
    const branchMetadataCallouts = getBranchConverterMetadataCallouts({
      targets: branchMetadataTargets,
      symbolSize: config.symbolSize,
      segments: branchMetadataSegments,
    })
    for (const callout of branchMetadataCallouts.values()) {
      envelope = unionEnvelope(envelope, callout.rect.left, callout.rect.right)
    }
  }

  return envelope
}

function getTrunkDeviceEnvelope(
  device: TrunkDevice,
  config: CircuitEnvelopeConfig,
  includeInlineMetadata = true
): HorizontalEnvelope {
  const symbolSize = config.symbolSize
  const halfSymbol = symbolSize / 2
  if (device.type === 'dc_bus') {
    const labelWidth = device.label?.trim()
      ? estimateTextWidth(device.label.trim(), TRUNK_DEVICE_LABEL_FONT_SIZE)
      : 0
    return {
      // The shared DC domain marker and the generous pointer target sit just
      // outside the electrical attachment at the left end of the rail.
      left: -20,
      right: Math.max(config.dcBusMinWidth, labelWidth),
    }
  }
  const connectionCount = getCircuitConverterDcConnectionCount(device)
  const bodyRight =
    supportsCircuitConverterDcConnections(device) && connectionCount > 1
      ? (connectionCount - 1) * getCircuitConverterOutputPitch(device) + halfSymbol
      : halfSymbol
  let envelope: HorizontalEnvelope = { left: -halfSymbol, right: Math.max(bodyRight, getParkedCoilsReach(device)) }
  const labelLines =
    device.type === 'protection'
      ? getProtectionOneWireLabelLines(device).map((line) => line.text)
      : [
          ...getVisibleConversionLabelParts(device).map((part) => part.text),
          ...getVisibleCertificationLabelParts(device).map((part) => part.text),
          ...(isSymbolLabelVisible(device.symbolLabelDisplay, 'trunkDeviceNotes', true) &&
          device.notes?.trim()
            ? [device.notes.trim()]
            : []),
        ]
  const labelWidth = Math.max(
    0,
    ...labelLines.map((line) => estimateTextWidth(line, TRUNK_DEVICE_LABEL_FONT_SIZE))
  )
  if (includeInlineMetadata && labelWidth > 0) {
    envelope = unionEnvelope(
      envelope,
      envelope.left,
      bodyRight + LABEL_OFFSET_FROM_SYMBOL + labelWidth
    )
  }

  const multiplier = getSupplyDeviceMultiplier(device)
  if (multiplier > 1) {
    const multiplierWidth = getMultiplierBadgeWidth(multiplier)
    envelope = unionEnvelope(envelope, envelope.left, bodyRight + multiplierWidth / 2)
  }
  return envelope
}

function getConverterLinkedDeviceOffset(
  circuit: Circuit,
  device: TrunkDevice,
  config: CircuitEnvelopeConfig
): number {
  const connection = device.converterDcConnection
  if (!connection) return 0
  const converter = [
    ...(circuit.trunkDevices ?? []),
    ...(circuit.branches ?? []).flatMap((branch) => branch.branchDevices ?? []),
  ].find((candidate) => candidate.id === connection.converterId)
  if (!converter || !supportsCircuitConverterDcConnections(converter)) return 0

  const primaryIds = new Set(
    getCircuitConverterPrimaryBranch(circuit, converter)?.endpointIds ?? []
  )
  const endpoints = circuit.endpoints.filter((endpoint) =>
    connection.connectionIndex === 0
      ? primaryIds.has(endpoint.id) &&
        (!endpoint.converterDcConnection ||
          (endpoint.converterDcConnection.converterId === converter.id &&
            endpoint.converterDcConnection.connectionIndex === 0))
      : endpoint.converterDcConnection?.converterId === converter.id &&
        endpoint.converterDcConnection.connectionIndex === connection.connectionIndex
  )
  const linkedDevices = getConverterOutputDevices(
    [
      ...(circuit.trunkDevices ?? []),
      ...(circuit.branches ?? []).flatMap((branch) => branch.branchDevices ?? []),
    ],
    connection
  )
  const deviceIndex = linkedDevices.findIndex((candidate) => candidate.id === device.id)
  const portX = getCircuitConverterPortOffset(converter, connection.connectionIndex)
  const chainLength = linkedDevices.length + endpoints.length
  if (chainLength === 1 || deviceIndex < 0) return portX
  if (linkedDevices.some((candidate) => candidate.type === 'dc_bus'))
    return portX + CIRCUIT_CONVERTER_OUTPUT_BRANCH_LEAD + deviceIndex * config.endpointSpacing
  return getCircuitConverterOutputChainXs({
    portX,
    deviceCount: linkedDevices.length,
    endpointOffsets: getEndpointXOffsets(
      endpoints,
      CIRCUIT_CONVERTER_OUTPUT_BRANCH_LEAD,
      config.endpointSpacing,
      config.applianceAfterSocketGap
    ),
  }).deviceXs[deviceIndex]!
}

function getConverterDcChildrenEnvelope(
  circuit: Circuit,
  device: TrunkDevice,
  config: CircuitEnvelopeConfig,
  metadataCallouts: Map<string, CircuitConverterMetadataCallout>
): HorizontalEnvelope | null {
  if (!supportsCircuitConverterDcConnections(device)) return null
  let envelope: HorizontalEnvelope | null = null
  const count = getCircuitConverterDcConnectionCount(device)
  const framedTargetIds = new Set(
    [...metadataCallouts.values()].flatMap((callout) => callout.sharedTargetIds)
  )
  const owningConverterBranch = (circuit.branches ?? []).find((branch) =>
    branch.branchDevices?.some((candidate) => candidate.id === device.id)
  )
  const primaryIds = new Set(
    (owningConverterBranch ?? getCircuitConverterPrimaryBranch(circuit, device))?.endpointIds ?? []
  )
  for (let connectionIndex = 0; connectionIndex < count; connectionIndex++) {
    const endpoints = circuit.endpoints.filter(
      (endpoint) =>
        (endpoint.converterDcConnection?.converterId === device.id &&
          endpoint.converterDcConnection.connectionIndex === connectionIndex) ||
        (connectionIndex === 0 && primaryIds.has(endpoint.id) && !endpoint.converterDcConnection)
    )
    const linkedDevices = getConverterOutputDevices(
      [
        ...(circuit.trunkDevices ?? []),
        ...(circuit.branches ?? []).flatMap((branch) => branch.branchDevices ?? []),
      ],
      { converterId: device.id, connectionIndex }
    )
    const portX = getCircuitConverterPortOffset(device, connectionIndex)
    const offsets = getEndpointXOffsets(
      endpoints,
      CIRCUIT_CONVERTER_OUTPUT_BRANCH_LEAD,
      config.endpointSpacing,
      config.applianceAfterSocketGap
    )
    const chainLength = linkedDevices.length + endpoints.length
    const hasRail = linkedDevices.some((candidate) => candidate.type === 'dc_bus')
    // Same positions as the drawn row (getCircuitConverterOutputChainXs); a DC rail output
    // keeps its compact device spacing.
    const chainXs = getCircuitConverterOutputChainXs({
      portX,
      deviceCount: linkedDevices.length,
      endpointOffsets: endpoints.map(
        (_, endpointIndex) => offsets[endpointIndex] ?? CIRCUIT_CONVERTER_OUTPUT_BRANCH_LEAD
      ),
      deviceStep: hasRail ? config.endpointSpacing : undefined,
    })
    const itemX = (index: number) =>
      index < linkedDevices.length
        ? (chainXs.deviceXs[index] ?? portX)
        : (chainXs.endpointXs[index - linkedDevices.length] ?? portX)
    const rowRight =
      chainLength === 0
        ? portX + CIRCUIT_CONVERTER_OUTPUT_BRANCH_LEAD
        : chainLength === 1
          ? portX
          : itemX(chainLength - 1)
    envelope = unionEnvelope(envelope ?? { left: portX, right: portX }, portX, rowRight)

    const linkedBus = linkedDevices.find((candidate) => candidate.type === 'dc_bus')
    if (linkedBus) {
      const busIndex = linkedDevices.findIndex((candidate) => candidate.id === linkedBus.id)
      const busBaseX = itemX(busIndex)
      const branchEnvelope = getDcBusBranchEnvelope(circuit, linkedBus.id, config)
      if (branchEnvelope) {
        envelope = unionEnvelope(
          envelope,
          busBaseX + branchEnvelope.left,
          busBaseX + branchEnvelope.right
        )
      }
    }
    endpoints.forEach((endpoint, endpointIndex) => {
      const endpointEnvelope = getEndpointEnvelope(
        endpoint,
        itemX(linkedDevices.length + endpointIndex),
        endpointIndex === endpoints.length - 1,
        config.symbolSize,
        !framedTargetIds.has(endpoint.id)
      )
      envelope = unionEnvelope(envelope!, endpointEnvelope.left, endpointEnvelope.right)
    })
    const endpointIds = new Set(endpoints.map((endpoint) => endpoint.id))
    const branchLabel = (circuit.branches ?? [])
      .find((branch) => branch.endpointIds.some((endpointId) => endpointIds.has(endpointId)))
      ?.label?.trim()
    if (branchLabel) {
      const labelRight = -BRANCH_LABEL_RIGHT_OFFSET
      envelope = unionEnvelope(
        envelope!,
        labelRight - estimateCircuitLabelWidth(branchLabel) - LABEL_SAFETY,
        labelRight
      )
    }
  }
  for (const callout of metadataCallouts.values()) {
    envelope = unionEnvelope(
      envelope ?? { left: callout.rect.left, right: callout.rect.right },
      callout.rect.left,
      callout.rect.right
    )
  }
  return envelope
}

function getCircuitNotesEnvelope(
  circuit: Circuit,
  orientation: 'horizontal' | 'vertical'
): HorizontalEnvelope | null {
  if (!circuit.notes?.trim() || circuit.notesVisible === false) return null
  const bounds = getCircuitNotesPaintBounds(circuit.notes, orientation)
  return { left: bounds.left, right: bounds.right }
}

export function measureCircuitLayoutEnvelope(
  circuit: Circuit,
  circuitMap: Map<string, Circuit>,
  protectionByCircuitId: Map<string, ProtectionDevice>,
  config: CircuitEnvelopeConfig,
  hasPanelAttachment: (protection: ProtectionDevice | undefined, circuit: Circuit) => boolean,
  memo = new Map<string, CircuitLayoutEnvelope>()
): CircuitLayoutEnvelope {
  const cached = memo.get(circuit.id)
  if (cached) return cached

  const protection = protectionByCircuitId.get(circuit.id)
  let envelope = getProtectionOwnEnvelope(circuit, protection, config)
  const rowEnvelopes: HorizontalEnvelope[] = []
  const runOptions = { protection, circuitMap }
  const branchEnvelope = getBranchesEnvelope(circuit, config, rowEnvelopes, runOptions)
  // Core-colour swatches stand left of every stem: widen the circuit, and space its risers by the same.
  const colourLeft = getScopedConductorColourLeft(circuit.id)
  const columnGutter = config.nestedGutter + colourLeft
  const runPlan = usesForkRowLayout(circuit, runOptions) ? planCircuitRuns(circuit, runOptions) : null
  const columnStarts = runPlan ? null : planCircuitColumns(circuit, rowEnvelopes.length, runOptions)
  let columnAnchorOffsets: number[] | undefined
  if (runPlan && rowEnvelopes.length === (circuit.branches?.length ?? -1)) {
    const columns = measureCircuitColumnOffsets(runPlan.runs.map((_, index) => index), getRunExtents(circuit, runPlan, rowEnvelopes, getStemDeviceExtents(circuit, config)), columnGutter)
    columnAnchorOffsets = columns.offsets
    envelope = unionEnvelope(envelope, columns.left, columns.right)
  } else if (columnStarts) {
    const columns = measureCircuitColumnOffsets(columnStarts, rowEnvelopes, columnGutter)
    columnAnchorOffsets = columns.offsets
    envelope = unionEnvelope(envelope, columns.left, columns.right)
  } else {
    envelope = unionEnvelope(envelope, branchEnvelope.left, branchEnvelope.right)
  }

  for (const device of circuit.trunkDevices ?? []) {
    if (circuitHasRootStems(circuit) && getTrunkDeviceStem(device) > 0) continue // measured around its own riser (getStemDeviceExtents)
    const metadataCallouts = supportsCircuitConverterDcConnections(device)
      ? getCircuitConverterMetadataCallouts({
          circuit,
          device,
          anchor: { x: 0, y: 0 },
          symbolSize: config.symbolSize,
          endpointSpacing: config.endpointSpacing,
          applianceAfterSocketGap: config.applianceAfterSocketGap,
        })
      : new Map<string, CircuitConverterMetadataCallout>()
    const deviceEnvelope = getTrunkDeviceEnvelope(device, config, !metadataCallouts.has(device.id))
    const deviceOffset = getConverterLinkedDeviceOffset(circuit, device, config)
    envelope = unionEnvelope(
      envelope,
      deviceOffset + deviceEnvelope.left,
      deviceOffset + deviceEnvelope.right
    )
    const dcChildrenEnvelope = getConverterDcChildrenEnvelope(
      circuit,
      device,
      config,
      metadataCallouts
    )
    if (dcChildrenEnvelope) {
      envelope = unionEnvelope(envelope, dcChildrenEnvelope.left, dcChildrenEnvelope.right)
    }
    if (device.type === 'dc_bus' && !device.converterDcConnection) {
      const branchEnvelope = getDcBusBranchEnvelope(circuit, device.id, config)
      if (branchEnvelope) {
        envelope = unionEnvelope(
          envelope,
          deviceOffset + branchEnvelope.left,
          deviceOffset + branchEnvelope.right
        )
      }
    }
  }

  if (colourLeft > 0) envelope = unionEnvelope(envelope, -colourLeft, 0)

  const notesEnvelope = getCircuitNotesEnvelope(circuit, config.circuitNotesOrientation)
  if (notesEnvelope) {
    envelope = unionEnvelope(envelope, notesEnvelope.left, notesEnvelope.right)
  }

  const nestedCircuits = (circuit.subCircuitIds ?? [])
    .map((id) => circuitMap.get(id))
    .filter((candidate): candidate is Circuit => candidate !== undefined)
  const nestedAnchorOffsets = new Map<string, number>()
  const dcBusDevice = (circuit.trunkDevices ?? []).find((device) => device.type === 'dc_bus')
  if (dcBusDevice && nestedCircuits.length > 0) {
    const orderedBusCircuitIds = dcBusDevice.dcBusProps?.branchCircuitIds ?? []
    const orderedChildren = [
      ...orderedBusCircuitIds
        .map((id) => nestedCircuits.find((child) => child.id === id))
        .filter((child): child is Circuit => !!child),
      ...nestedCircuits.filter((child) => !orderedBusCircuitIds.includes(child.id)),
    ]
    const busOffset = getConverterLinkedDeviceOffset(circuit, dcBusDevice, config)
    let anchorOffset = busOffset + config.dcBusBranchLeadIn
    let previousRight: number | null = null
    orderedChildren.forEach((child) => {
      const childEnvelope = measureCircuitLayoutEnvelope(
        child,
        circuitMap,
        protectionByCircuitId,
        config,
        hasPanelAttachment,
        memo
      )
      if (previousRight != null) {
        anchorOffset = previousRight + config.nestedGutter - childEnvelope.left
      }
      nestedAnchorOffsets.set(child.id, anchorOffset)
      envelope = unionEnvelope(
        envelope,
        anchorOffset + childEnvelope.left,
        anchorOffset + childEnvelope.right
      )
      previousRight = anchorOffset + childEnvelope.right
    })
    const railRight = Math.max(
      busOffset + config.dcBusMinWidth,
      ...[...nestedAnchorOffsets.values()].map(
        (childAnchor) => childAnchor + config.secondaryBusExtension
      )
    )
    envelope = unionEnvelope(envelope, busOffset - 20, railRight)
  } else if (nestedCircuits.length === 1) {
    const child = nestedCircuits[0]!
    const childEnvelope = measureCircuitLayoutEnvelope(
      child,
      circuitMap,
      protectionByCircuitId,
      config,
      hasPanelAttachment,
      memo
    )
    // Rows in columns: what is nested on top stands above the last column, where the trunk ends.
    const lastColumnX = columnAnchorOffsets?.at(-1) ?? 0
    nestedAnchorOffsets.set(child.id, lastColumnX)
    envelope = unionEnvelope(envelope, lastColumnX + childEnvelope.left, lastColumnX + childEnvelope.right)
  } else if (nestedCircuits.length > 1) {
    const protection = protectionByCircuitId.get(circuit.id)
    const hasPanel = hasPanelAttachment(protection, circuit)
    const panelColumnWidth = hasPanel
      ? Math.max(
          config.secondaryBusPanelColumnWidth,
          config.secondaryBusPanelLabelWidth?.(protection, circuit) ?? 0
        )
      : 0
    const lastColumnX = columnAnchorOffsets?.at(-1) ?? 0
    let anchorOffset = lastColumnX + (hasPanel ? panelColumnWidth : 0)
    let previousRight: number | null = null

    nestedCircuits.forEach((child) => {
      const childEnvelope = measureCircuitLayoutEnvelope(
        child,
        circuitMap,
        protectionByCircuitId,
        config,
        hasPanelAttachment,
        memo
      )
      if (previousRight != null) {
        anchorOffset = previousRight + config.nestedGutter - childEnvelope.left
      }
      nestedAnchorOffsets.set(child.id, anchorOffset)
      envelope = unionEnvelope(
        envelope,
        anchorOffset + childEnvelope.left,
        anchorOffset + childEnvelope.right
      )
      previousRight = anchorOffset + childEnvelope.right
    })
  }

  const result: CircuitLayoutEnvelope = {
    left: envelope.left,
    right: envelope.right,
    nestedAnchorOffsets,
    ...(columnAnchorOffsets ? { columnAnchorOffsets } : {}),
  }
  memo.set(circuit.id, result)
  return result
}
