import type { Circuit, Installation, Panel, WireSegment } from '@/types/schema'
import type { WireRun } from '@/types/projectV2'
import type { WireConductorColour } from '@/types/wireSegmentDerived'
import { findWireRunForAnchor } from '@/lib/projectV2/wireRuns'
import { deriveSeedConductors } from '@/lib/projectV2/wireRunSeed'
import { isWireLabelVisibleForSegment } from '@/lib/wireLabelVisibility'
import { walkPanels } from '@/lib/panel/panelTree'
import { resolveConductorColours, toWireConductorColours } from './conductorColours'
import { conductorColourReserveCores, conductorColourVerticalReserve } from './conductorColourLayout'
import { resolveConductorPhases } from './conductorColourPhases'
import { circuitIdFromWireAnchor } from './conductorMarks'
import { findSectionWireOverride, getSectionRefFromWireSegment } from './sectionWireOverrides'

/** Mirroring leaves float noise on y of a horizontal piece. */
const STRAIGHT_TOLERANCE = 0.01

const isVertical = (segment: WireSegment) =>
  Math.abs(segment.startPoint.x - segment.endPoint.x) <= STRAIGHT_TOLERANCE && segment.startPoint.y !== segment.endPoint.y

const lengthOf = (segment: WireSegment) =>
  Math.abs(segment.endPoint.x - segment.startPoint.x) + Math.abs(segment.endPoint.y - segment.startPoint.y)

/**
 * The circuit-layer flag of a piece: a module output's own flag, else section override, domain
 * override and circuit, as `showWireLengthLabel` resolves. `own` is true for a module output,
 * which belongs to that wire alone; every other layer is a fallback that colours the stem only.
 */
function layerFlag(
  segment: WireSegment,
  circuitOf: (id: string | undefined) => Circuit | undefined
): { value: boolean | undefined; own: boolean } {
  const circuit = circuitOf(segment.circuitId)
  if (!circuit) return { value: undefined, own: false }
  if (segment.domoticaOutputGroup !== undefined && segment.fromElementId) {
    const props = circuit.endpoints.find((endpoint) => endpoint.id === segment.fromElementId)?.domoticaProps
    const wires = segment.domoticaOutputGroup === 'control' ? props?.controlOutputWires : props?.endpointOutputWires
    const output = wires?.[segment.domoticaOutputIndex ?? 0]?.showConductorColours
    if (output !== undefined) return { value: output, own: true }
  }
  const ref = getSectionRefFromWireSegment(segment)
  return {
    value:
      (ref ? findSectionWireOverride(circuit, ref)?.showConductorColours : undefined) ??
      circuit.domainWireOverrides?.[segment.domain ?? 'AC']?.showConductorColours ??
      circuit.showConductorColours,
    own: false,
  }
}

/**
 * Stamps `segment.conductorColours` once per cable: on the vertical stem when the run has one,
 * else on its horizontal piece (where the cable caption is drawn by default). The flag is the
 * run's own `labels.showConductorColours`, else the circuit layer; a layer flag colours the stem
 * only. Never on rails, busbar runs or `trunkContinuation` pieces.
 */
export function stampConductorColours(
  segments: WireSegment[],
  runs: readonly WireRun[],
  panels: readonly Panel[],
  installation?: Installation
): void {
  let circuits: Map<string, Circuit> | undefined
  const circuitOf = (id: string | undefined): Circuit | undefined => {
    if (!id) return undefined
    if (!circuits) {
      circuits = new Map()
      for (const panel of walkPanels([...panels]))
        for (const circuit of [...panel.circuits, ...panel.protections.flatMap((p) => p.circuits ?? [])])
          circuits.set(circuit.id, circuit)
    }
    return circuits.get(id)
  }
  const candidates: Array<{
    segment: WireSegment
    anchors: string[]
    run: WireRun | undefined
    rank: number
    colours: WireConductorColour[]
  }> = []
  for (const segment of segments) {
    delete segment.conductorColours
    if (segment.trunkContinuation || segment.type === 'mainBus' || segment.type === 'secondaryBus' || segment.wireBusGroup) continue
    const anchors = segment.wireAnchor ? [segment.wireAnchor] : segment.wireAnchors ?? []
    if (!anchors.length) continue
    const anchorRuns = anchors.map((anchor) => findWireRunForAnchor(runs, anchor))
    if (anchorRuns.some((run) => run?.medium === 'busbar')) continue
    const layer = layerFlag(segment, circuitOf)
    const own = anchorRuns.map((run) => run?.labels?.showConductorColours)
    if (!own.every((flag) => (flag ?? layer.value) === true)) continue
    const colourOwn = own.every((flag) => flag === true) || layer.own
    const vertical = isVertical(segment)
    // The swatches are drawn beside straight pieces only, so a diagonal never takes the stamp.
    if (!vertical && Math.abs(segment.startPoint.y - segment.endPoint.y) > STRAIGHT_TOLERANCE) continue
    if (!colourOwn && !vertical) continue
    const colours = toWireConductorColours(resolveConductorColours({
      cable: segment.cable,
      conductors: anchorRuns[0]?.conductors ?? deriveSeedConductors(segment.cable),
      phases: resolveConductorPhases({
        domain: segment.domain,
        circuitId: segment.circuitId ?? circuitIdFromWireAnchor(anchors[0]),
        panels,
        installation,
      }),
      conductorsOverridden: anchorRuns[0]?.conductorsOverridden,
      medium: anchorRuns[0]?.medium,
    }))
    if (!colours.length) continue
    // Of several pieces of one cable (a stem cut by devices), the row goes where it fits.
    const fits = vertical && lengthOf(segment) >= conductorColourVerticalReserve(conductorColourReserveCores(colours))
    candidates.push({
      segment, anchors, run: anchorRuns[0], colours,
      rank: (vertical ? 4 : 0) + (isWireLabelVisibleForSegment(segment) ? 2 : 0) + (fits ? 8 : 0),
    })
  }
  candidates.sort((a, b) => b.rank - a.rank || lengthOf(b.segment) - lengthOf(a.segment))
  const covered = new Set<string>()
  for (const { segment, anchors, colours } of candidates) {
    if (anchors.every((anchor) => covered.has(anchor))) continue
    anchors.forEach((anchor) => covered.add(anchor))
    segment.conductorColours = colours
  }
}

/** The circuit-layer flag a wire run falls back on (domain override, then the circuit itself). */
export function circuitConductorColoursFlag(circuit: Circuit | undefined, domain: 'AC' | 'DC'): boolean | undefined {
  return circuit?.domainWireOverrides?.[domain]?.showConductorColours ?? circuit?.showConductorColours
}

/**
 * Core colours of one wire run for views that have no drawn segment (the structure view): the
 * same flag (run, else circuit layer), mask and resolver the one-wire stamp uses. Undefined when
 * the run shows none.
 */
export function resolveRunConductorColours({
  run,
  cable,
  domain,
  circuitId,
  panels,
  installation,
}: {
  run: WireRun
  cable: WireSegment['cable']
  domain: 'AC' | 'DC'
  circuitId: string | undefined
  panels: readonly Panel[]
  installation?: Installation
}): WireConductorColour[] | undefined {
  if (run.medium === 'busbar' || installation?.oneWireHiddenCaptions?.includes('conductorColours')) return undefined
  let circuit: Circuit | undefined
  if (circuitId)
    for (const panel of walkPanels([...panels]))
      circuit ??= [...panel.circuits, ...panel.protections.flatMap((p) => p.circuits ?? [])].find((c) => c.id === circuitId)
  if ((run.labels?.showConductorColours ?? circuitConductorColoursFlag(circuit, domain)) !== true) return undefined
  const colours = resolveConductorColours({
    cable,
    conductors: run.conductors ?? deriveSeedConductors(cable),
    phases: resolveConductorPhases({ domain, circuitId, panels, installation }),
    conductorsOverridden: run.conductorsOverridden,
    medium: run.medium,
  })
  return colours.length ? toWireConductorColours(colours) : undefined
}
