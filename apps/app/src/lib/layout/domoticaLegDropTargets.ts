/** Dashed drop spots past a symbol on a domotica output; a symbol dropped there starts a new leg. */
import { domoticaLegDropTarget, getDomoticaLegStart, getDomoticaWireLegOutputs } from '@/lib/eendraad/domoticaLegTargets'
import { DOMOTICA_BOX_WIDTH } from '@/lib/domoticaLayout'
import { getHorizontalDomoticaModuleGeometry } from './domoticaHorizontalColumns'
import { getDomoticaOutputFeeds } from '@/lib/eendraad/domoticaForkLegs'
import { isActualEndpointSymbol } from '@/utils/symbolMapping'
import { isSharedJunctionSymbol } from '@/lib/junctionIdentity'
import type { SymbolMetadata } from '@/lib/symbols'
import type { Circuit } from '@/types/schema'
import type { Point } from '@/types/ui'
import { DOMOTICA_LEG_RISER_OFFSET } from './domoticaLegConstants'
import { isDrawnHorizontalDomotica } from './domoticaHorizontalGeometry'
import { getPanelDiagramId } from './bottomUpLayout'
import { getDropZoneCentre, type DropZoneRect } from './newLineDropZone'
import type { BranchDropTargets } from './branchDropInteraction'
import type { BottomUpLayoutResult } from './bottomUpLayout'

/** Half a symbol: the box stops short of the symbols on both sides. */
const SYMBOL_CLEARANCE = 12

/**
 * The box covers the wire past the junction and grows up along the riser once there are legs. A load
 * cannot go between the junction and the next load, so it gets the whole piece; devices that can be
 * inserted there keep a small box at the riser.
 */
function legZone(circuit: Circuit, tapId: string, positions: Map<string, Point>, wholePiece: boolean): DropZoneRect | null {
  const tap = positions.get(tapId)
  if (!tap) return null
  const ref = circuit.endpoints.find((endpoint) => endpoint.id === tapId)!.domoticaChildProps!
  const feeds = getDomoticaOutputFeeds(circuit.endpoints.filter((endpoint) =>
    endpoint.domoticaChildProps?.parentEndpointId === ref.parentEndpointId && endpoint.domoticaChildProps.outputIndex === ref.outputIndex))
  const fed = [...feeds].flatMap(([id, feed]) => feed === tapId && positions.has(id) ? [positions.get(id)!] : [])
  const module = circuit.endpoints.find((endpoint) => endpoint.id === ref.parentEndpointId)
  if (isDrawnHorizontalDomotica(module, circuit.endpoints)) {
    // Transposed: the chain runs upward and the legs stand to the right, so the box covers the wire
    // above the junction and grows right over the leg columns.
    const bottom = tap.y - SYMBOL_CLEARANCE + 2
    const narrowTop = tap.y - DOMOTICA_LEG_RISER_OFFSET - 14
    const top = wholePiece && fed.length ? Math.min(narrowTop, Math.max(...fed.map((point) => point.y)) + SYMBOL_CLEARANCE) : narrowTop
    return { left: tap.x - 6, right: Math.max(tap.x + DOMOTICA_LEG_RISER_OFFSET, ...fed.map((point) => point.x + SYMBOL_CLEARANCE)), top, bottom }
  }
  const left = tap.x + SYMBOL_CLEARANCE - 2
  const narrow = tap.x + DOMOTICA_LEG_RISER_OFFSET + 14
  const right = wholePiece && fed.length ? Math.max(narrow, Math.min(...fed.map((point) => point.x)) - SYMBOL_CLEARANCE) : narrow
  const top = Math.min(tap.y - 19, ...fed.map((point) => point.y - SYMBOL_CLEARANCE))
  return { left, right, top, bottom: tap.y + (wholePiece ? 6 : -3) }
}

function horizontalLeg(circuit: Circuit, tapId: string): boolean {
  const parentId = circuit.endpoints.find((endpoint) => endpoint.id === tapId)?.domoticaChildProps?.parentEndpointId
  return isDrawnHorizontalDomotica(circuit.endpoints.find((endpoint) => endpoint.id === parentId), circuit.endpoints)
}

export function collectDomoticaLegDropTargets(layout: BottomUpLayoutResult, symbol: SymbolMetadata, result: BranchDropTargets): void {
  for (const panel of layout.panels) {
    const diagramId = getPanelDiagramId(panel)
    const positions = new Map(panel.elements.filter((element) => element.type === 'endpoint').map((element) => [element.endpointId!, element.position]))
    for (const { circuit } of panel.circuits) {
      for (const endpoint of circuit.endpoints) {
        if (!getDomoticaLegStart(circuit, endpoint.id)) continue
        // Past a junction a load cannot go in between, so the leg spot takes the whole piece; past any other
        // symbol the ordinary insert zone keeps that piece and the leg spot stays small at the riser.
        const zone = legZone(circuit, endpoint.id, positions, isActualEndpointSymbol(symbol) && isSharedJunctionSymbol(endpoint.symbol))
        if (!zone) continue
        const position = positions.get(endpoint.id)!
        result.intents.push({
          id: `${diagramId}/${circuit.id}/domotica-leg/${endpoint.id}`, kind: 'fork', zone, point: getDropZoneCentre(zone),
          wirePoint: horizontalLeg(circuit, endpoint.id)
            ? { x: position.x, y: position.y - DOMOTICA_LEG_RISER_OFFSET }
            : { x: position.x + DOMOTICA_LEG_RISER_OFFSET, y: position.y },
          target: { ...domoticaLegDropTarget(panel.ownerPanelId ?? panel.panel.id, circuit.id, endpoint.id), diagramId }, direction: 1, radiusPx: 10,
        })
        result.regions.push(zone)
        result.circuitIds.add(circuit.id)
      }
      collectDomoticaWireLegTargets(panel, diagramId, circuit, positions, result)
    }
  }
}

/**
 * Leg spots on the wire of each used output, just past the module: a symbol dropped there taps that wire
 * beside what the output already carries. A horizontal module's spot sits above the body over the connector;
 * a vertical one's right of the box beside the output wire.
 */
function collectDomoticaWireLegTargets(
  panel: BottomUpLayoutResult['panels'][number], diagramId: string, circuit: Circuit, positions: Map<string, Point>, result: BranchDropTargets
): void {
  for (const module of circuit.endpoints) {
    const outputs = getDomoticaWireLegOutputs(circuit, module)
    const position = positions.get(module.id)
    if (!outputs.length || !position) continue
    const horizontal = isDrawnHorizontalDomotica(module, circuit.endpoints)
    const body = horizontal ? getHorizontalDomoticaModuleGeometry(module, position, circuit.endpoints) : null
    for (const output of outputs) {
      if (!getDomoticaLegStart(circuit, module.id, output)) continue
      const firstOnOutput = circuit.endpoints.find((endpoint) => endpoint.domoticaChildProps?.parentEndpointId === module.id &&
        endpoint.domoticaChildProps.outputIndex === output && !endpoint.domoticaChildProps.fork)
      const port = body
        ? body.outputs[output]
        : firstOnOutput && positions.get(firstOnOutput.id) && { x: position.x + DOMOTICA_BOX_WIDTH / 2, y: positions.get(firstOnOutput.id)!.y }
      if (!port) continue
      const zone: DropZoneRect = horizontal
        ? { left: port.x - 6, right: port.x + DOMOTICA_LEG_RISER_OFFSET + 14, top: port.y - DOMOTICA_LEG_RISER_OFFSET - 4, bottom: port.y - 2 }
        : { left: port.x + 2, right: port.x + DOMOTICA_LEG_RISER_OFFSET + 6, top: port.y - DOMOTICA_LEG_RISER_OFFSET - 14, bottom: port.y - 3 }
      result.intents.push({
        id: `${diagramId}/${circuit.id}/domotica-leg/${module.id}/output-${output}`, kind: 'fork', zone, point: getDropZoneCentre(zone),
        wirePoint: horizontal ? { x: port.x, y: port.y - DOMOTICA_LEG_RISER_OFFSET } : { x: port.x + DOMOTICA_LEG_RISER_OFFSET, y: port.y },
        target: { ...domoticaLegDropTarget(panel.ownerPanelId ?? panel.panel.id, circuit.id, module.id, output), diagramId }, direction: 1, radiusPx: 10,
      })
      result.regions.push(zone)
      result.circuitIds.add(circuit.id)
    }
  }
}
