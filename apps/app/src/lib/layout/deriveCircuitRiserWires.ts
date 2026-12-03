/**
 * Manual risers: a second cable leaving the breaker. The trunk splits at a node just above the breaker output, below the
 * cable captions; a lead runs to riser k, and every stem draws its own vertical with its own caption.
 */
import type { Circuit, Panel, ProtectionDevice, WireSegment } from '@/types/schema'
import { generateId } from '@/utils'
import type { CircuitSectionRef } from '@/lib/wires/sectionWireOverrides'
import { applyNodeWireInset, getCircuitWirePropertiesForDomain, getTrunkDomainAfterNode } from './circuitWireDerivationSupport'
import { getCircuitConverterDcConnectionCount, supportsCircuitConverterDcConnections } from './circuitConverterGeometry'
import type { TrunkDevice } from '@/types/schema'
import { getRiserDeviceNodes } from './trunkDeviceNodes'
import { continueSegment, deriveCircuitColumnWires, getBranchNodeStem, getCircuitCrossbarY } from './deriveCircuitColumnWires'
import { parseCircuitTrunkWire } from './layoutTreeCircuitColumns'
import type { LayoutNode } from './layoutTree'

type Point2 = { x: number; y: number }

/** Manual riser stems (k > 0) drawn for this circuit, from its lead nodes. */
export function getManualRiserStems(mcbNode: LayoutNode): number[] {
  return mcbNode.children.flatMap((node) => {
    const wire = parseCircuitTrunkWire(node)
    return wire?.kind === 'stemLead' ? [wire.stem] : []
  }).sort((a, b) => a - b)
}

export interface ManualRiserWireInput {
  mcbNode: LayoutNode
  circuit: Circuit
  panel: Panel
  protection?: ProtectionDevice | null
  /** The trunk's single vertical as drawn without risers (breaker output up to the top of the trunk). */
  trunkSegment: WireSegment
  branchNodes: LayoutNode[]
  /** Base of a cable caption starting at `start` for a stem whose caption ends at `crossbarY` (if any). */
  labelBaseEnd: (start: Point2, end: Point2, crossbarY?: number) => Point2
  /** Label visibility of the trunk's own cable above the split (it keeps its caption like every riser). */
  upperHideLabel?: boolean
}

export interface ManualRiserWires {
  /** Replaces `trunkSegment`: the stub up to the split and the trunk above it. */
  trunk: WireSegment[]
  /** The vertical of each manual riser, keyed by stem (also the base of its crossbar and automatic columns). */
  riserSegments: Map<number, WireSegment>
  /** Leads, in drawing order, after the riser verticals. */
  segments: WireSegment[]
}

const endsAtMultiOutputConverter = (node: LayoutNode): boolean => {
  const device = node.domainRef as TrunkDevice | undefined
  return supportsCircuitConverterDcConnections(device) && getCircuitConverterDcConnectionCount(device) > 1
}

const center = (node: LayoutNode): number => node.bounds.y + node.bounds.height / 2

export function deriveManualRiserWires(input: ManualRiserWireInput): ManualRiserWires {
  const { mcbNode, circuit, protection, trunkSegment, branchNodes } = input
  const leads = mcbNode.children.filter((node) => parseCircuitTrunkWire(node)?.kind === 'stemLead')
  const splitY = center(leads[0]!)
  const x = trunkSegment.startPoint.x
  const stub = {
    ...continueSegment(trunkSegment, trunkSegment.startPoint, { x, y: splitY }),
  }
  const upperStart = { x, y: splitY }
  const upper: WireSegment = {
    ...trunkSegment, id: generateId(), startPoint: upperStart,
    wireLabelBaseEndPoint: input.labelBaseEnd(upperStart, trunkSegment.endPoint),
    ...('upperHideLabel' in input ? { hideWireLabel: input.upperHideLabel } : {}),
  }
  const riserSegments = new Map<number, WireSegment>()
  const segments: WireSegment[] = []
  for (const lead of leads) {
    const wire = parseCircuitTrunkWire(lead)!
    const riserNode = mcbNode.children.find((node) => {
      const other = parseCircuitTrunkWire(node)
      return other?.kind === 'riser' && other.manual && other.stem === wire.stem
    })
    if (!riserNode) continue
    const riserX = riserNode.bounds.x + riserNode.bounds.width / 2
    const rows = branchNodes.filter((node) => getBranchNodeStem(node) === wire.stem && (node.branchLayout?.column?.index ?? 0) === wire.column)
    const crossbarY = getCircuitCrossbarY(mcbNode, wire.stem)
    const topY = rows.length ? Math.min(...rows.map(center)) : riserNode.bounds.y
    const nearestRowY = rows.length ? Math.max(...rows.map(center)) : topY
    // The riser's cable leaves the protection, or the topmost trunk device of the shared part.
    const sectionRef: CircuitSectionRef = { fromElementType: trunkSegment.fromElementType as CircuitSectionRef['fromElementType'], fromElementId: trunkSegment.fromElementId ?? protection?.id, domain: trunkSegment.domain, riserStem: wire.stem }
    const props = getCircuitWirePropertiesForDomain(circuit, trunkSegment.domain ?? 'AC', sectionRef)
    const start = { x: riserX, y: splitY }
    // Devices on this riser cut its cable into sections, each with its own cable, section reference and caption.
    const devices = getRiserDeviceNodes(mcbNode, wire.stem).filter((node) => node.bounds.y < splitY && node.bounds.y > topY)
    const nodes: Array<LayoutNode | undefined> = [undefined, ...devices, undefined]
    let riser: WireSegment | undefined
    let firstSection: WireSegment | undefined
    // The cable is AC until a converter on this riser turns it to DC; a converter with several outputs ends it (its outputs draw their own wires).
    let domain = trunkSegment.domain ?? 'AC'
    for (let index = 0; index < nodes.length - 1; index++) {
      const fromNode = nodes[index]
      const toNode = nodes[index + 1]
      if (fromNode) domain = getTrunkDomainAfterNode(domain, fromNode)
      if (!toNode && fromNode && endsAtMultiOutputConverter(fromNode)) continue
      const from = { x: riserX, y: fromNode ? fromNode.bounds.y : splitY }
      const to = { x: riserX, y: toNode ? toNode.bounds.y : topY }
      const ref: CircuitSectionRef = fromNode
        ? { fromElementType: 'endpoint', fromElementId: fromNode.domainId, ...(toNode ? { toElementType: 'endpoint' as const, toElementId: toNode.domainId } : {}), domain, riserStem: wire.stem }
        : { ...sectionRef, ...(toNode ? { toElementType: 'endpoint' as const, toElementId: toNode.domainId } : {}) }
      const sectionProps = index === 0 ? props : getCircuitWirePropertiesForDomain(circuit, domain, ref)
      const last = !toNode
      const startPoint = fromNode ? applyNodeWireInset(from, to, fromNode) : from
      const endPoint = toNode ? applyNodeWireInset(to, from, toNode) : to
      const labelEnd = last ? { x: riserX, y: crossbarY ?? nearestRowY } : endPoint
      riser = {
        ...trunkSegment, id: generateId(), startPoint, endPoint, riserStem: wire.stem, domain,
        fromElementType: ref.fromElementType, fromElementId: ref.fromElementId, toElementType: ref.toElementType, toElementId: ref.toElementId,
        cable: sectionProps.cable, inTube: sectionProps.inTube, wireRoute: sectionProps.wireRoute, inWall: sectionProps.inWall,
        // Unset shows the caption only on a protection output, so a riser leaving a trunk device says so explicitly; later sections follow the trunk: shown only when asked.
        hideWireLabel: index === 0 ? sectionProps.hideWireLabel ?? (trunkSegment.fromElementType === 'protection' ? undefined : false) : sectionProps.hideWireLabel ?? true,
        ...(last ? { wireLabelEndPoint: labelEnd } : { wireLabelEndPoint: undefined }),
        wireLabelBaseEndPoint: input.labelBaseEnd(startPoint, labelEnd, last ? crossbarY : undefined),
      }
      firstSection ??= riser
      segments.push(riser)
    }
    if (!riser) continue
    riserSegments.set(wire.stem, riser)
    segments.push(continueSegment(firstSection ?? riser, { x, y: splitY }, start)) // the lead is the cable below the riser's first device (AC before a converter)
  }
  return { trunk: [stub, upper], riserSegments, segments }
}

/**
 * The trunk segment the risers split off from: the one that holds the split, i.e. from the protection or the topmost
 * device of the shared part up to the next device (a meter between rows) or the top of the trunk's own rows. Without
 * devices between rows that is the last trunk segment.
 */
function findSplitSegment(segments: readonly WireSegment[], lastTrunkSegment: WireSegment, mcbNode: LayoutNode): WireSegment {
  const lead = mcbNode.children.find((node) => parseCircuitTrunkWire(node)?.kind === 'stemLead')
  if (!lead) return lastTrunkSegment
  const splitY = center(lead)
  const holdsSplit = (segment: WireSegment) => segment.type === 'vertical' && segment.circuitId === lastTrunkSegment.circuitId && !segment.trunkContinuation &&
    segment.startPoint.x === lastTrunkSegment.startPoint.x && segment.startPoint.y >= splitY && segment.endPoint.y <= splitY && segment.fromElementType !== undefined
  // The trunk's own converter may stand above the split (as high as the risers' converters): the cable below it is still AC.
  return segments.find((segment) => holdsSplit(segment) && segment.domain === lastTrunkSegment.domain) ?? segments.find(holdsSplit) ?? lastTrunkSegment
}

/**
 * Risers on a trunk with devices: the trunk segment that holds the split (the topmost device of the shared part up to
 * the top of the trunk's own rows, or up to a device between rows) is cut at the split into a stub and the trunk's own
 * cable, and every riser leaves from the split. Without risers it only adds the automatic columns, as before. The cut
 * segment is removed from `segments`.
 */
export function deriveTrunkDeviceColumnWires(
  segments: WireSegment[],
  lastTrunkSegment: WireSegment | undefined,
  input: Omit<ManualRiserWireInput, 'trunkSegment' | 'upperHideLabel'>,
): WireSegment[] {
  if (!lastTrunkSegment || !getManualRiserStems(input.mcbNode).length) return deriveCircuitColumnWires(input.mcbNode, lastTrunkSegment)
  const splitSegment = findSplitSegment(segments, lastTrunkSegment, input.mcbNode)
  const index = segments.indexOf(splitSegment)
  if (index >= 0) segments.splice(index, 1)
  const props = getCircuitWirePropertiesForDomain(input.circuit, splitSegment.domain ?? 'AC', {
    fromElementType: splitSegment.fromElementType as CircuitSectionRef['fromElementType'], fromElementId: splitSegment.fromElementId, domain: splitSegment.domain,
  })
  const risers = deriveManualRiserWires({ ...input, trunkSegment: splitSegment, upperHideLabel: props.hideWireLabel ?? false })
  return [...risers.trunk, ...risers.segments, ...deriveCircuitColumnWires(input.mcbNode, risers.trunk[1], risers.riserSegments)]
}
