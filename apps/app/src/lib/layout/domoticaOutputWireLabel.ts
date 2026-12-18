/**
 * Room for the cable captions on the wires of a domotica module's outputs: the wire after the module and
 * every wire further along an output's chain. Output wires are short, so a piece that shows its cable grows
 * to fit it. Captions are opt-in; fork geometry keeps structural clearance while labels are hidden.
 *
 * The editor stores a wire's specification on the project's wire runs (anchored on the symbol the wire runs
 * into); older projects and agents may use `domoticaProps.endpointOutputWires`. The layout registers both
 * per symbol before it measures anything.
 */
import type { Circuit, Endpoint } from '@/types/schema'
import type { WireRun } from '@/types/projectV2'
import { DOMOTICA_BRANCH_LEAD, DOMOTICA_OUTPUT_SPACING } from '@/lib/domoticaLayout'
import { formatWireLabel, measureTextWidth, WIRE_LABEL_FONT_SIZE } from '@/lib/wireTextLabel'
import { formatWireLengthMeters } from '@/lib/wires/wireFingerprint'
import { deriveWireAnchorKey } from '@/lib/projectV2/wireRuns'
import { applyWireRunsToSegments, stampWireSegmentAnchors } from '@/lib/wires/wireIdentity'
import { DOMOTICA_HORIZONTAL_CHAIN_STEP, DOMOTICA_HORIZONTAL_OUTPUT_LEAD, isDrawnHorizontalDomotica } from './domoticaHorizontalGeometry'
import { getScopedConductorColourWire } from './conductorColourSpacing'
import { isJunctionIdentityVisibleByDefault, isSharedJunctionSymbol } from '@/lib/junctionIdentity'
import { isSymbolLabelVisible } from '@/lib/symbolLabels'
import { getDomoticaOutputFeeds, getDomoticaOutputLegs } from '@/lib/eendraad/domoticaForkLegs'
import { getIncomingDomoticaOutputWire } from '@/lib/eendraad/domoticaOutputCable'

/** Cable shown when an output inherits the circuit's cable (not known here): a typical caption. */
const INHERITED_CABLE_CAPTION = 'XVB 3G2.5'
/** Space kept clear of the caption at both ends of the wire. */
const CAPTION_MARGIN = 4
/** Part of the wire hidden under a symbol at one end. */
const CHILD_INSET = 14
/** Length taken by the route and tube markers on a wire. */
export const ROUTE_MARKER_SPACE = 40
/** Bottom part of a horizontal output wire taken by the output's own label (D1.1) above the module. */
export const HORIZONTAL_OUTPUT_LABEL_BAND = 18
/** Extra length so a centred caption clears a leg's riser near the start of its piece. */
const RISER_CLEARANCE = 14
/**
 * On a horizontal module a symbol's channel is written under it, across the wire running in. The
 * centred caption of that wire needs this much extra length to stay clear of it (both ends).
 */
export const HORIZONTAL_CHANNEL_CLEARANCE = 24
/** Nudge the main-run caption clear of a fork riser without crowding its next symbol. */
export const DOMOTICA_FORK_MAIN_CAPTION_SHIFT = 6

/** Nudge a vertical module's main-run captions away from fork risers. */
export function createDomoticaForkCaptionOffset(
  outputNodes: readonly { domainRef?: unknown }[],
  horizontal: boolean
): (endpointId: string | undefined) => number | undefined {
  if (horizontal) return () => undefined
  const forkAfterIds = new Set(outputNodes.flatMap(({ domainRef }) => {
    const forkAfter = (domainRef as Endpoint | undefined)?.domoticaChildProps?.fork?.afterEndpointId
    return forkAfter ? [forkAfter] : []
  }))
  return (endpointId) => endpointId && forkAfterIds.has(endpointId)
    ? DOMOTICA_FORK_MAIN_CAPTION_SHIFT
    : undefined
}

/** Caption length of the wire running into a symbol, as registered by the last layout pass. */
const captions = new WeakMap<Endpoint, number>()
/** Clearance kept for forked output geometry even while the captions are hidden. */
const forkClearances = new WeakMap<Endpoint, number>()
/** Symbols whose incoming output wire has a route or tube of its own, so draws markers. */
const marked = new WeakSet<Endpoint>()
const markedIds = new Set<string>()
/** Caption lines of the wire into a symbol, and the row height a vertical module needs for its outputs. */
const captionLines = new WeakMap<Endpoint, number>()
const pitches = new WeakMap<Endpoint, number>()
/** Height of the core-colour row under a vertical module's output wire (dots and codes). */
const colourHeights = new WeakMap<Endpoint, number>()
/** Per vertical module with legs: rows each output takes (1 plus its legs). */
const outputRows = new WeakMap<Endpoint, number[]>()
const LINE_HEIGHT = 9
const LEG_CHANNEL_PITCH = 34
const TALL_ROW_PITCH = 32

function showsNumberAbove(endpoint: Endpoint): boolean {
  return endpoint.symbol !== 'terminal_strip' && isSharedJunctionSymbol(endpoint.symbol) &&
    isSymbolLabelVisible(endpoint.symbolLabelDisplay, 'junctionIdentityLabel', isJunctionIdentityVisibleByDefault(endpoint.symbol))
}
/** Height of the route markers under a wire. */
const MARKER_HEIGHT = 12

function captionWidth(lines: string[]): number {
  return Math.ceil(Math.max(0, ...lines.map((line) => measureTextWidth(line, 'Figtree', WIRE_LABEL_FONT_SIZE))))
}

function runCaption(run: WireRun, anchor: string): string[] {
  if (run.labels?.hideWireLabel ?? true) return []
  const lines = [formatWireLabel({ cable: run.cable })]
  if ((run.labels?.showFireClassLabel ?? true) && run.cable.fireClass) lines.push(run.cable.fireClass)
  const length = run.segmentLengths?.[anchor]
  if (run.labels?.showWireLengthLabel && length) lines.push(`≈ ${formatWireLengthMeters(length)}`)
  return lines
}

/** Symbols whose incoming wires leave a forked output and need stable layout clearance. */
const fanned = new Set<string>()

function registerFannedWires(circuit: Circuit): void {
  const outputs = new Map<string, Endpoint[]>()
  for (const endpoint of circuit.endpoints) {
    fanned.delete(endpoint.id)
    const ref = endpoint.domoticaChildProps
    if (!ref) continue
    const key = `${ref.parentEndpointId}:${ref.outputIndex}`
    outputs.set(key, [...(outputs.get(key) ?? []), endpoint])
  }
  // A circuit-wide label setting also hides the captions that would otherwise be forced on fork legs.
  if (circuit.hideWireLabel === true) return
  for (const members of outputs.values()) {
    const [main, ...legs] = getDomoticaOutputLegs(members)
    const taps = new Set(legs.map((leg) => leg.afterEndpointId))
    for (const [id, feed] of getDomoticaOutputFeeds(members)) if (feed && taps.has(feed)) fanned.add(id)
    // A leg on the output wire splits it at the module, so the main run's first wire is fanned too.
    const head = main?.members[0]
    if (head && taps.has(head.domoticaChildProps?.parentEndpointId)) fanned.add(head.id)
  }
}

/** Records, for every symbol on a domotica output, how long the caption of the wire into it is. */
export function registerDomoticaOutputCaptions(circuits: readonly Circuit[], runs: readonly WireRun[]): void {
  const byAnchor = new Map(runs.flatMap((run) => run.members.map((anchor) => [anchor, run] as const)))
  for (const circuit of circuits) {
    registerFannedWires(circuit)
    for (const endpoint of circuit.endpoints) {
      const ref = endpoint.domoticaChildProps
      if (!ref) continue
      const anchor = (['AC', 'DC'] as const)
        .map((domain) => deriveWireAnchorKey({ kind: 'circuit-section', circuitId: circuit.id, nodeRef: `endpoint:${endpoint.id}`, domain }))
        .find((key) => byAnchor.has(key))
      const run = anchor ? byAnchor.get(anchor) : undefined
      // Forks need enough horizontal room to keep their risers clear when captions are hidden.
      // This reserve is geometry only: labels remain opt-in on each wire.
      const clearanceCable = run?.cable ?? getIncomingDomoticaOutputWire(circuit.endpoints, endpoint.id)?.cable ?? circuit.cable
      const clearanceLines = fanned.has(endpoint.id)
        ? [clearanceCable ? formatWireLabel({ cable: clearanceCable }) : INHERITED_CABLE_CAPTION,
          ...(clearanceCable?.fireClass ? [clearanceCable.fireClass] : [])]
        : []
      const clearance = captionWidth(clearanceLines)
      let lines = run && anchor ? runCaption(run, anchor) : []
      if (!run) {
        const module = circuit.endpoints.find((candidate) => candidate.id === ref.parentEndpointId)
        const wire = module?.domoticaProps?.endpointOutputWires?.[ref.outputIndex]
        if (wire?.hideWireLabel === false && module?.domoticaProps?.endpointChildEndpointIds?.[ref.outputIndex] === endpoint.id) {
          lines = [wire.cable ? formatWireLabel({ cable: wire.cable }) : INHERITED_CABLE_CAPTION]
          if (wire.showFireClassLabel && wire.cable?.fireClass) lines.push(wire.cable.fireClass)
          if (wire.showWireLengthLabel && wire.wireLengthM) lines.push(`≈ ${formatWireLengthMeters(wire.wireLengthM)}`)
        }
      }
      // A core-colour row needs the wire as long as the row is wide (vertical module) or tall (horizontal).
      const colours = getScopedConductorColourWire(endpoint.id)
      const parent = circuit.endpoints.find((candidate) => candidate.id === ref.parentEndpointId)
      const horizontalParent = !!parent && isDrawnHorizontalDomotica(parent, circuit.endpoints)
      colourHeights.set(endpoint, horizontalParent ? 0 : colours.height)
      const colourNeed = horizontalParent ? colours.height : colours.width
      captions.set(endpoint, Math.max(captionWidth(lines), colourNeed))
      forkClearances.set(endpoint, clearance)
      captionLines.set(endpoint, lines.length)
      // Only a setting made on this wire draws markers; a route inherited from the circuit shows on its trunk.
      const wire = circuit.endpoints.find((candidate) => candidate.id === ref.parentEndpointId)?.domoticaProps?.endpointOutputWires?.[ref.outputIndex]
      const hasRoute = run ? (run.route !== undefined && run.route !== 'none') || run.inTube === true : !!(wire?.wireRoute || wire?.inTube)
      if (hasRoute) { marked.add(endpoint); markedIds.add(endpoint.id) } else { marked.delete(endpoint); markedIds.delete(endpoint.id) }
    }
    // Text sits above a wire and markers below it, so a module using them needs taller output rows.
    for (const module of circuit.endpoints) {
      if (module.symbol !== 'domotica') continue
      let pitch = DOMOTICA_OUTPUT_SPACING
      for (const child of circuit.endpoints) {
        if (child.domoticaChildProps?.parentEndpointId !== module.id) continue
        const text = (captionLines.get(child) ?? 0) * LINE_HEIGHT
        const symbols = (marked.has(child) ? MARKER_HEIGHT : 0) + (colourHeights.get(child) ?? 0)
        if (text || symbols) pitch = Math.max(pitch, text + symbols + 4)
      }
      // A junction number above its box, or the label under a chained module, needs a taller row.
      if (circuit.endpoints.some((child) => child.domoticaChildProps?.parentEndpointId === module.id &&
        (child.symbol === 'domotica' || showsNumberAbove(child)))) {
        pitch = Math.max(pitch, TALL_ROW_PITCH)
      }
      pitches.set(module, pitch)
      const byOutput = new Map<number, Endpoint[]>()
      for (const child of circuit.endpoints) {
        const ref = child.domoticaChildProps
        if (ref?.parentEndpointId === module.id) byOutput.set(ref.outputIndex, [...(byOutput.get(ref.outputIndex) ?? []), child])
      }
      const rows: number[] = []
      for (const [index, members] of byOutput) rows[index] = getDomoticaOutputLegs(members).length
      outputRows.set(module, rows)
      // Legs carry their channel under each load; without room for it the loads would stagger sideways.
      if (rows.some((count) => count > 1) && [...byOutput.values()].flat().some((child) => child.domoticaChildProps?.channel)) {
        pitches.set(module, Math.max(pitch, LEG_CHANNEL_PITCH))
      }
    }
  }
}

export { stampWireSegmentAnchors }

/** Applies the project's wire runs and flags the domotica output wires that draw route markers. */
export function applyWireRunsAndOutputMarkers(...args: Parameters<typeof applyWireRunsToSegments>): void {
  applyWireRunsToSegments(...args)
  for (const segment of args[0]) {
    if (segment.domoticaOutputGroup !== undefined && segment.toElementId && markedIds.has(segment.toElementId)) segment.domoticaRouteMarkers = true
  }
}

/** Distance between the output rows of a vertical module. */
export function getDomoticaOutputPitch(module: Endpoint | null | undefined): number {
  return (module && pitches.get(module)) || DOMOTICA_OUTPUT_SPACING
}

/**
 * Distance from the top of a vertical module's outputs down to output `index`. Legs rise above their
 * output, so every output (the first included) makes room for its own legs.
 */
export function getDomoticaOutputOffset(module: Endpoint | null | undefined, index: number): number {
  const rows = (module && outputRows.get(module)) || []
  let total = 0
  for (let output = 0; output <= index; output++) total += (rows[output] ?? 1) - (output === 0 ? 1 : 0)
  return total * getDomoticaOutputPitch(module)
}

/** Lines drawn for output `index` of a module: its main run plus its legs (1 without legs). */
export function getDomoticaOutputLineCount(module: Endpoint | null | undefined, index: number): number {
  return Math.max(1, (module && outputRows.get(module)?.[index]) || 1)
}

/** Height taken by the first `count` outputs of a vertical module, legs included. */
export function getDomoticaOutputSpan(module: Endpoint | null | undefined, count: number): number {
  return getDomoticaOutputOffset(module, Math.max(0, count - 1))
}

export interface DomoticaOutputSpacing {
  /** Distance from the module to the first symbol of its outputs. */
  lead: number
  /** Extra distance added before the symbol at each chain position (index 0 is always 0). */
  extraBefore: number[]
}

/**
 * Spacing of one module's outputs. `rows` holds the symbols of each output in chain order. The whole module
 * shares it, so the symbols of its outputs stay lined up.
 */
export function getDomoticaOutputSpacing(
  rows: Iterable<readonly Endpoint[]>,
  horizontal: boolean,
  chainStep: number
): DomoticaOutputSpacing {
  const longest: number[] = []
  for (const row of rows) {
    // A leg's symbols share the columns right of the symbol it starts after.
    const legs = getDomoticaOutputLegs(row)
    // Text on a piece that a leg's riser leaves from keeps clear of that riser on both sides.
    const risers = new Set(legs.slice(1).map((leg) => leg.column))
    for (const leg of legs) leg.members.forEach((child, position) => {
      const index = leg.column + position
      const caption = Math.max(captions.get(child) ?? 0, forkClearances.get(child) ?? 0)
      // Markers sit on the other side of the wire from the text, so the longer of the two decides.
      const width = marked.has(child) ? Math.max(caption, ROUTE_MARKER_SPACE) : caption
      const channel = horizontal && child.domoticaChildProps?.channel ? HORIZONTAL_CHANNEL_CLEARANCE : 0
      const needed = width ? width + (risers.has(index) ? RISER_CLEARANCE : 0) + channel : 0
      longest[index] = Math.max(longest[index] ?? 0, needed)
    })
  }
  const base = horizontal ? DOMOTICA_HORIZONTAL_OUTPUT_LEAD : DOMOTICA_BRANCH_LEAD
  const first = longest[0] ?? 0
  const lead = first
    ? Math.max(base, first + CAPTION_MARGIN * 2 + CHILD_INSET + (horizontal ? HORIZONTAL_OUTPUT_LABEL_BAND : 0))
    : base
  const step = horizontal ? DOMOTICA_HORIZONTAL_CHAIN_STEP : chainStep
  const extraBefore = longest.map((caption, index) =>
    index && caption ? Math.max(0, caption + CAPTION_MARGIN * 2 + CHILD_INSET * 2 - step) : 0)
  return { lead, extraBefore }
}

/** Total extra distance up to and including the symbol at `chainIndex`. */
export function domoticaChainExtra(spacing: DomoticaOutputSpacing, chainIndex: number): number {
  return spacing.extraBefore.slice(0, chainIndex + 1).reduce((sum, extra) => sum + extra, 0)
}
