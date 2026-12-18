import type { WireRun } from '@/types/projectV2'
import type { CableSpec, Circuit, Installation, Panel } from '@/types/schema'
import { getScopedControlLinkNote } from '@/lib/controlLink/controlLinkNoteContext'
import { getAllCircuits } from '@/lib/eendraad/projectElectricalDomain'
import { deriveSeedConductors } from '@/lib/projectV2/wireRunSeed'
import { deriveWireAnchorKey } from '@/lib/projectV2/wireRuns'
import { resolveConductorColours } from '@/lib/wires/conductorColours'
import { resolveConductorPhases } from '@/lib/wires/conductorColourPhases'
import {
  COLOUR_ALONG_MARGIN,
  COLOUR_ROUTE_SIGN_SHIFT,
  conductorColourHorizontalReserve,
  conductorColourLeftReserve,
  conductorColourReserveCores,
  conductorColourVerticalReserve,
  measureConductorColours,
  type ConductorColourCoreInput,
} from '@/lib/wires/conductorColourLayout'
import { getCircuitBranches } from './endpointChains'
import { converterOutputPitchKey } from './converterOutputPitch'
import { isDrawnHorizontalDomotica } from './domoticaHorizontalGeometry'
import { getCircuitConverterDcConnectionCount, supportsCircuitConverterDcConnections } from './circuitConverterGeometry'
import { DOMOTICA_OUTPUT_COLOURS_PER_ROW } from '@/lib/wires/oneWireConductorColourLayout'
import { collectConductorMarkGaps, conductorMarkGapKey } from './conductorMarkSpacing'
import { getCircuitStemAnchors } from './circuitStemAnchors'

/**
 * Room the core-colour swatches need, reserved through the layout scope
 * (`controlLinkNoteContext`) exactly like the conductor-mark spacing: the key exists only for
 * circuits that actually show colours, so every other circuit's geometry is untouched.
 *
 * - `conductor-colour-left:<circuitId>`: how far the circuit's envelope widens to the left of its
 *   stem, so the swatch row never reaches the previous circuit. Riser columns, which draw their
 *   own stems, are spaced by the same amount.
 * - `conductor-colour-rise:<circuitId>`: the stem height between breaker and first branch.
 * - `conductor-mark-gap:<endpointId>` (shared with the conductor marks, the larger wins): a
 *   horizontal branch wire long enough for its row. Not for the piece that leaves a stem which
 *   already shows the row: both are one cable, and a cable draws its colours once.
 */
const LEFT_MARGIN = 4
/** A branch wire's visible length without any decoration (see conductorMarkSpacing). */
const DEFAULT_ENDPOINT_WIRE = 18
const DEFAULT_LEAD_IN_WIRE = 12

export const conductorColourLeftKey = (circuitId: string) => `conductor-colour-left:${circuitId}`
export const conductorColourRiseKey = (circuitId: string) => `conductor-colour-rise:${circuitId}`

function scoped(key: string): number {
  const value = Number(getScopedControlLinkNote(key))
  return Number.isFinite(value) && value > 0 ? value : 0
}

/** Extra room left of the circuit's stem for its core-colour row (0 when it shows none). */
export function getScopedConductorColourLeft(circuitId: string): number {
  return scoped(conductorColourLeftKey(circuitId))
}

/** Stem height the circuit's core-colour row needs (0 when it shows none). */
export function getScopedConductorColourRise(circuitId: string): number {
  return scoped(conductorColourRiseKey(circuitId))
}

const reserveCores = conductorColourReserveCores

function hiddenByMask(installation: Installation | undefined): boolean {
  return installation?.oneWireHiddenCaptions?.includes('conductorColours') === true
}

function layerFlag(circuit: Circuit, domain: 'AC' | 'DC'): boolean | undefined {
  if (circuit.sectionWireOverrides?.some((entry) => entry.showConductorColours === true)) return true
  return circuit.domainWireOverrides?.[domain]?.showConductorColours ?? circuit.showConductorColours
}

function coresOf(
  circuit: Circuit,
  domain: 'AC' | 'DC',
  run: WireRun | undefined,
  panels: readonly Panel[],
  installation: Installation | undefined,
  cableOverride?: CableSpec
): ConductorColourCoreInput[] {
  const cable = run?.cable ?? cableOverride ?? circuit.cable
  return reserveCores(
    resolveConductorColours({
      cable,
      conductors: run?.conductors ?? deriveSeedConductors(cable),
      phases: resolveConductorPhases({ domain, circuitId: circuit.id, panels, installation }),
      conductorsOverridden: run?.conductorsOverridden,
      medium: run?.medium,
    })
  )
}

type Domain = 'AC' | 'DC'

/** A route or tube sign left of the wire moves the row further left. */
function routeSignShift(circuit: Circuit, run: WireRun | undefined): number {
  const signs = run
    ? run.inTube === true || (run.route !== undefined && run.route !== 'none')
    : circuit.inTube === true || circuit.wireRoute !== undefined
  return signs ? COLOUR_ROUTE_SIGN_SHIFT : 0
}

/** The run of a section in either domain: a wire behind an AC/DC converter is anchored `:DC`. */
function findSectionRun(
  runs: ReadonlyMap<string, WireRun>,
  circuitId: string,
  nodeRef: string,
  preferred: Domain
): { run: WireRun; domain: Domain; anchor: string } | undefined {
  for (const domain of preferred === 'AC' ? (['AC', 'DC'] as const) : (['DC', 'AC'] as const)) {
    const anchor = deriveWireAnchorKey({ kind: 'circuit-section', circuitId, nodeRef, domain })
    const run = runs.get(anchor)
    if (run) return { run, domain, anchor }
  }
  return undefined
}

/** A stem anchor and its twin in the other domain. */
const bothDomains = (anchor: string): Array<{ anchor: string; domain: Domain }> => {
  const domain: Domain = anchor.endsWith(':DC') ? 'DC' : 'AC'
  const other: Domain = domain === 'AC' ? 'DC' : 'AC'
  return [{ anchor, domain }, { anchor: anchor.slice(0, -2) + other, domain: other }]
}

/**
 * Layout-scope entries for every circuit that shows core colours on its stem, every branch wire
 * and domotica output wire that shows them on its own piece, and every converter whose leads do.
 * Empty when the display mask hides conductor colours.
 */
export function collectConductorColourReserves(
  panels: readonly Panel[],
  runs: ReadonlyMap<string, WireRun>,
  installation?: Installation
): Array<[string, string]> {
  if (hiddenByMask(installation)) return []
  const entries: Array<[string, string]> = []
  for (const circuit of panels.flatMap(getAllCircuits)) {
    const home: Domain = circuit.dcBusSource ? 'DC' : 'AC'
    const layers = { AC: layerFlag(circuit, 'AC'), DC: layerFlag(circuit, 'DC') }
    const anchors = getCircuitStemAnchors(circuit)
    const stems = anchors.map((anchor) => {
      const candidates = bothDomains(anchor)
      return candidates.find(({ anchor: key }) => runs.has(key)) ?? candidates[0]!
    })
    const colouredStems = new Set<string>()
    if (
      stems.length > 0 &&
      stems.every(({ anchor, domain }) => {
        const run = runs.get(anchor)
        return run?.medium !== 'busbar' && (run?.labels?.showConductorColours ?? layers[domain]) === true
      })
    ) {
      let left = 0
      let rise = 0
      for (const { anchor, domain } of stems) {
        const cores = coresOf(circuit, domain, runs.get(anchor), panels, installation)
        left = Math.max(left, conductorColourLeftReserve(cores) + (cores.length ? routeSignShift(circuit, runs.get(anchor)) : 0))
        rise = Math.max(rise, conductorColourVerticalReserve(cores))
      }
      if (left > 0) {
        entries.push([conductorColourLeftKey(circuit.id), String(left + LEFT_MARGIN)])
        entries.push([conductorColourRiseKey(circuit.id), String(rise)])
        for (const { anchor } of stems) colouredStems.add(anchor)
      }
    }
    getCircuitBranches(circuit).forEach((endpoints, branchIndex) => {
      const afterDevice = !!circuit.branches?.[branchIndex]?.branchDevices?.length
      endpoints.forEach((endpoint, index) => {
        const found = findSectionRun(runs, circuit.id, `endpoint:${endpoint.id}`, home)
        // A layer flag colours the stem only; a branch wire needs its own run flag.
        if (!found || found.run.medium === 'busbar' || found.run.labels?.showConductorColours !== true) return
        if (colouredStems.has(found.anchor)) return
        const cores = coresOf(circuit, found.domain, found.run, panels, installation)
        const leadIn = index === 0 && !afterDevice
        const gap =
          conductorColourHorizontalReserve(cores) + COLOUR_ALONG_MARGIN -
          (leadIn ? DEFAULT_LEAD_IN_WIRE : DEFAULT_ENDPOINT_WIRE)
        if (gap > 0) entries.push([conductorMarkGapKey(endpoint.id), String(Math.ceil(gap))])
      })
    })
    collectConverterPitches(circuit, runs, layers.DC, panels, installation, entries)
    collectDomoticaOutputReserves(circuit, runs, home, panels, installation, entries)
  }
  return entries
}

/** Gap kept between a lead's row and the neighbouring lead. */
const OUTPUT_PITCH_MARGIN = 4

/** A converter's outputs stand far enough apart that each lead's row clears its left neighbour. */
function collectConverterPitches(
  circuit: Circuit,
  runs: ReadonlyMap<string, WireRun>,
  dcLayer: boolean | undefined,
  panels: readonly Panel[],
  installation: Installation | undefined,
  entries: Array<[string, string]>
): void {
  for (const device of circuit.trunkDevices ?? []) {
    if (!supportsCircuitConverterDcConnections(device) || device.supplyPath || device.supplyDcBusId) continue
    const count = getCircuitConverterDcConnectionCount(device)
    if (count < 2) continue
    let pitch = 0
    for (let connectionIndex = 0; connectionIndex < count; connectionIndex++) {
      const lead = circuit.endpoints.find(
        (endpoint) =>
          endpoint.converterDcConnection?.converterId === device.id &&
          endpoint.converterDcConnection.connectionIndex === connectionIndex
      )
      if (!lead) continue
      const found = findSectionRun(runs, circuit.id, `endpoint:${lead.id}`, 'DC')
      if (found?.run.medium === 'busbar') continue
      if ((found?.run.labels?.showConductorColours ?? dcLayer) !== true) continue
      const cores = coresOf(circuit, found?.domain ?? 'DC', found?.run, panels, installation)
      pitch = Math.max(pitch, conductorColourLeftReserve(cores) + OUTPUT_PITCH_MARGIN + routeSignShift(circuit, found?.run))
    }
    if (pitch > 0) entries.push([converterOutputPitchKey(device.id), String(pitch)])
  }
}

/** Key of a domotica output wire's row size: `width,height`, as the wire's own row will be drawn. */
export const conductorColourWireKey = (endpointId: string) => `conductor-colour-wire:${endpointId}`

/** Width and height of the core-colour row of the wire into a domotica output symbol (0 when none). */
export function getScopedConductorColourWire(endpointId: string): { width: number; height: number } {
  const [width, height] = (getScopedControlLinkNote(conductorColourWireKey(endpointId)) ?? '').split(',').map(Number)
  return { width: width && width > 0 ? width : 0, height: height && height > 0 ? height : 0 }
}

function collectDomoticaOutputReserves(
  circuit: Circuit,
  runs: ReadonlyMap<string, WireRun>,
  home: Domain,
  panels: readonly Panel[],
  installation: Installation | undefined,
  entries: Array<[string, string]>
): void {
  for (const endpoint of circuit.endpoints) {
    const ref = endpoint.domoticaChildProps
    if (!ref) continue
    const module = circuit.endpoints.find((candidate) => candidate.id === ref.parentEndpointId)
    const found = findSectionRun(runs, circuit.id, `endpoint:${endpoint.id}`, home)
    const moduleWire = (ref.outputGroup === 'control'
      ? module?.domoticaProps?.controlOutputWires
      : module?.domoticaProps?.endpointOutputWires)?.[ref.outputIndex]
    const own = found ? found.run.labels?.showConductorColours : moduleWire?.showConductorColours
    if (own !== true || found?.run.medium === 'busbar') continue
    const cores = coresOf(circuit, found?.domain ?? home, found?.run, panels, installation, moduleWire?.cable)
    const perRow = module && isDrawnHorizontalDomotica(module, circuit.endpoints) ? DOMOTICA_OUTPUT_COLOURS_PER_ROW : 10
    const measure = measureConductorColours(cores, perRow)
    entries.push([conductorColourWireKey(endpoint.id), `${Math.ceil(measure.width)},${Math.ceil(measure.height)}`])
  }
}

/** Writes the reserves into the layout scope map; a shared gap key keeps the larger of the two. */
export function applyConductorColourReserves(
  scope: Map<string, string>,
  entries: ReadonlyArray<readonly [string, string]>
): void {
  for (const [key, value] of entries) {
    const known = Number(scope.get(key))
    if (!Number.isFinite(known) || Number(value) > known) scope.set(key, value)
  }
}

/**
 * Conductor marks and core colours widen branch spacing through the same layout scope: the
 * marks' gaps first, then the colours' reserves (the larger of two shared gap keys wins).
 */
export function addConductorWireSpacing(
  scope: Map<string, string>,
  panels: readonly Panel[],
  runs: readonly WireRun[],
  installation?: Installation
): void {
  const byAnchor = new Map(runs.flatMap((run) => run.members.map((anchor) => [anchor, run] as const)))
  for (const [key, value] of collectConductorMarkGaps(panels, byAnchor)) scope.set(key, value)
  applyConductorColourReserves(scope, collectConductorColourReserves(panels, byAnchor, installation))
}
