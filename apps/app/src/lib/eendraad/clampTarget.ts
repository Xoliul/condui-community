/**
 * Maps a clamp coil's stored target onto the drawn one-wire cables and back. The target names the
 * connections a cable carries, so it follows the cable through layout changes.
 */
import type { Installation, Point2, WireSegment } from '@/types/schema'
import type { ClampConductor, ClampTarget } from '@/types/energyMeter'
import { normalizeNominalVoltageSystem } from '@/constants/nominalVoltage'
import { getInstallationPhases, supportsExplicitPhaseSelection } from '@/lib/wires/phaseAssignment'

type VoltageSystem = Installation['nominalVoltage']['system']

/** Half the long and short axis of the coil ellipse. */
export const CLAMP_COIL_RADIUS = { across: 7.2, along: 3 }

export type ClampableWire = Pick<
  WireSegment,
  'panelId' | 'startPoint' | 'endPoint' | 'wireAnchor' | 'wireAnchors' | 'wireBusGroup'
> & Partial<Pick<WireSegment, 'domain' | 'phaseAssignment' | 'circuitId' | 'fromElementId' | 'fromElementType'>>

export interface CoilPlacement {
  point: Point2
  /** Direction of the measured cable; the coil lies across it. */
  axis: 'vertical' | 'horizontal'
  /** Side the cable is fed from (a drawn cable runs from its feed); the lead never leaves that way. */
  feed?: 'up' | 'down' | 'left' | 'right'
}

/** Which way a drawn cable piece's feed lies, seen from a point on it. */
function feedOf(wire: ClampableWire): NonNullable<CoilPlacement['feed']> {
  const dx = wire.startPoint.x - wire.endPoint.x
  const dy = wire.startPoint.y - wire.endPoint.y
  return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'left' : 'right') : dy < 0 ? 'up' : 'down'
}

/** The connections a drawn segment carries. Busbars and unconnected stubs carry none to clamp. */
export function getClampAnchors(wire: ClampableWire): string[] {
  if (wire.wireBusGroup) return []
  const anchors = wire.wireAnchor ? [wire.wireAnchor] : [...(wire.wireAnchors ?? [])].sort()
  if (anchors.length || !wire.circuitId || !wire.fromElementId || wire.fromElementType === 'protection') return anchors
  // The cable out of a device that feeds nothing yet (an inverter's DC side, say) has no connection
  // to be named by; name it by the device it leaves.
  return [`circuit:${wire.circuitId}:out-of:${wire.fromElementId}:${wire.domain ?? 'AC'}`]
}

const lengthOf = (wire: ClampableWire): number =>
  Math.hypot(wire.endPoint.x - wire.startPoint.x, wire.endPoint.y - wire.startPoint.y)

const axisOf = (wire: ClampableWire): CoilPlacement['axis'] =>
  Math.abs(wire.endPoint.x - wire.startPoint.x) > Math.abs(wire.endPoint.y - wire.startPoint.y)
    ? 'horizontal'
    : 'vertical'

/** The drawn pieces of one cable, in derivation order. */
function runOf<T extends ClampableWire>(wires: readonly T[], panelId: string, anchors: string[]): T[] {
  const key = anchors.join('|')
  return wires.filter((wire) => wire.panelId === panelId && lengthOf(wire) > 0 && getClampAnchors(wire).join('|') === key)
}

export interface AvoidRect {
  x: number
  y: number
  width: number
  height: number
}

/** Room kept between a coil and the end of its cable piece, so it never sits in a symbol. */
const END_CLEARANCE = 6
/** Step of the search for a spot clear of text. */
const SLIDE_STEP = 2

/** The nearest point of a cable piece, from `t`, where the coil covers none of `avoid`; `t` itself when none is. */
function slideClear(wire: ClampableWire, t: number, avoid: readonly AvoidRect[]): number {
  if (!avoid.length) return t
  const length = lengthOf(wire)
  const horizontal = axisOf(wire) === 'horizontal'
  const halfX = horizontal ? CLAMP_COIL_RADIUS.along : CLAMP_COIL_RADIUS.across
  const halfY = horizontal ? CLAMP_COIL_RADIUS.across : CLAMP_COIL_RADIUS.along
  const clear = (at: number) => {
    const x = wire.startPoint.x + (wire.endPoint.x - wire.startPoint.x) * at
    const y = wire.startPoint.y + (wire.endPoint.y - wire.startPoint.y) * at
    return !avoid.some((r) => x + halfX > r.x && x - halfX < r.x + r.width && y + halfY > r.y && y - halfY < r.y + r.height)
  }
  if (clear(t)) return t
  const margin = Math.min(0.5, END_CLEARANCE / length)
  for (let step = SLIDE_STEP; step <= length; step += SLIDE_STEP) {
    const found = [t - step / length, t + step / length].find((at) => at >= margin && at <= 1 - margin && clear(at))
    if (found !== undefined) return found
  }
  return t
}

/** Where a target's coil is drawn; it slides along its cable piece off `avoid` (text) when it can. */
export function resolveClampTarget(
  target: ClampTarget,
  wires: readonly ClampableWire[],
  panelId: string,
  avoid: readonly AvoidRect[] = []
): CoilPlacement | null {
  // Rows added to or removed from a shared stem change what it carries: take the closest match.
  const wanted = new Set(target.anchors)
  let best: { score: number; anchors: string[] } | null = null
  for (const wire of wires) {
    if (wire.panelId !== panelId) continue
    const anchors = getClampAnchors(wire)
    const shared = anchors.filter((anchor) => wanted.has(anchor)).length
    if (!shared) continue
    const score = shared / (wanted.size + anchors.length - shared)
    if (!best || score > best.score) best = { score, anchors }
  }
  if (!best) return null
  const run = runOf(wires, panelId, best.anchors)
  let remaining = Math.min(1, Math.max(0, target.at)) * run.reduce((sum, wire) => sum + lengthOf(wire), 0)
  for (const [index, wire] of run.entries()) {
    const length = lengthOf(wire)
    if (remaining > length && index < run.length - 1) {
      remaining -= length
      continue
    }
    const t = slideClear(wire, Math.min(1, remaining / length), avoid)
    return {
      point: {
        x: wire.startPoint.x + (wire.endPoint.x - wire.startPoint.x) * t,
        y: wire.startPoint.y + (wire.endPoint.y - wire.startPoint.y) * t,
      },
      axis: axisOf(wire),
      feed: feedOf(wire),
    }
  }
  return null
}

/** The clampable cable of this board nearest to a point, as a target and the coil it would draw. */
export function findClampTargetAt(
  point: Point2,
  wires: readonly ClampableWire[],
  panelId: string,
  tolerance: number,
  avoid: readonly AvoidRect[] = []
): { target: ClampTarget; placement: CoilPlacement; wire: ClampableWire } | null {
  let best: { distance: number; wire: ClampableWire; anchors: string[]; t: number } | null = null
  for (const wire of wires) {
    if (wire.panelId !== panelId) continue
    const length = lengthOf(wire)
    const anchors = getClampAnchors(wire)
    if (!anchors.length || length === 0) continue
    const dx = wire.endPoint.x - wire.startPoint.x
    const dy = wire.endPoint.y - wire.startPoint.y
    const margin = Math.min(0.5, END_CLEARANCE / length)
    const projected = ((point.x - wire.startPoint.x) * dx + (point.y - wire.startPoint.y) * dy) / (length * length)
    const t = Math.min(1 - margin, Math.max(margin, projected))
    const distance = Math.hypot(point.x - wire.startPoint.x - dx * t, point.y - wire.startPoint.y - dy * t)
    if (distance <= tolerance && (!best || distance < best.distance)) best = { distance, wire, anchors, t }
  }
  if (!best) return null
  const run = runOf(wires, panelId, best.anchors)
  const total = run.reduce((sum, wire) => sum + lengthOf(wire), 0)
  const before = run.slice(0, run.indexOf(best.wire)).reduce((sum, wire) => sum + lengthOf(wire), 0)
  const target = { anchors: best.anchors, at: Math.round(((before + best.t * lengthOf(best.wire)) / total) * 1000) / 1000 }
  const placement = resolveClampTarget(target, wires, panelId, avoid)
  return placement ? { target, placement, wire: best.wire } : null
}

/** A drawn piece of the cable a target names, best match first, on any board unless one is given. */
export function findClampTargetWire<T extends ClampableWire>(
  target: Pick<ClampTarget, 'anchors'>,
  wires: readonly T[],
  panelId?: string
): T | null {
  const wanted = new Set(target.anchors)
  let best: { score: number; wire: T } | null = null
  for (const wire of wires) {
    if (panelId !== undefined && wire.panelId !== panelId) continue
    const anchors = getClampAnchors(wire)
    const shared = anchors.filter((anchor) => wanted.has(anchor)).length
    if (!shared) continue
    const score = shared / (wanted.size + anchors.length - shared)
    if (!best || score > best.score) best = { score, wire }
  }
  return best?.wire ?? null
}

/**
 * The conductors of a cable a coil can go round: only what the installation and that cable carry.
 * A single-phase system has L and N, a three-phase one the phases the cable is wired with, DC its pair.
 */
export function clampConductorOptions(
  wire: Pick<ClampableWire, 'domain' | 'phaseAssignment'> | null,
  system?: VoltageSystem
): ClampConductor[] {
  if (!wire) return []
  if (wire.domain === 'DC' || wire.phaseAssignment?.kind === 'dc') return ['DC+', 'DC-']
  const normalized = normalizeNominalVoltageSystem(system ?? '3N~')
  if (normalized === 'DC') return []
  if (!supportsExplicitPhaseSelection(normalized)) return normalized === '1~' ? ['L'] : ['L', 'N']
  const assignment = wire.phaseAssignment
  const installed = getInstallationPhases(normalized)
  const phases = (['L1', 'L2', 'L3'] as const).filter(
    (phase) => installed.includes(phase) && (!assignment || assignment.kind === 'inherit' || assignment.phases.includes(phase))
  )
  const neutral = installed.includes('N') &&
    (!assignment || assignment.kind === 'inherit' ? true : assignment.phases.includes('N') ||
      (assignment.neutral !== 'not_present' && assignment.neutral !== 'not_used'))
  return [...phases, ...(neutral ? (['N'] as const) : [])]
}
