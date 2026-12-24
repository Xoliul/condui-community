/**
 * Room for the coils of a clamp meter that are on no cable. They hang on branches off a stem beside
 * the meter, the first level with it and each next one a pitch higher. `clampLinks.ts` draws them
 * and the layout reserves the same room, so the next row and the next circuit stay clear.
 */
import type { Endpoint, Panel, TrunkDevice } from '@/types/schema'
import type { ClampTarget } from '@/types/energyMeter'
import { isClampMeter } from '@/lib/eendraad/clampMeter'
import { collectClampMeters, getClampTargets } from '@/lib/eendraad/clampMeterTargets'
import { CLAMP_COIL_RADIUS } from '@/lib/eendraad/clampTarget'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getWireInsets } from './wireInsets'

/** Stem offset from the meter's edge, branch length from the stem to the coil's centre, and pitch. */
export const PARKED_STEM = 10
export const PARKED_BRANCH = 28
/** At least the coil handle's diameter, so each coil can be picked. */
export const PARKED_PITCH = 16
/** Kept free right of the waiting coils, before the next label. */
const PARKED_CLEARANCE = 8

type Meter = Pick<Endpoint | TrunkDevice, 'symbol' | 'energyMeterProps'>

/** Coils of each meter whose cable was deleted: they wait beside the meter again, though their target is still stored. */
const coilsWithoutCable = new WeakMap<Meter, number>()

/** Called once per layout pass, before anything is measured. */
export function registerCoilsWithoutCable(panels: Panel[]): void {
  const targeted = collectClampMeters(panels).filter(({ meter }) => getClampTargets(meter.energyMeterProps).some(Boolean))
  if (!targeted.length) return
  const nodesByCircuit = new Map<string, Set<string>>()
  const protections = new Set<string>()
  for (const panel of walkPanels(panels)) {
    for (const protection of panel.protections ?? []) protections.add(protection.id)
    for (const circuit of collectCircuits(panel)) {
      nodesByCircuit.set(circuit.id, new Set([
        ...circuit.endpoints, ...(circuit.trunkDevices ?? []), ...(circuit.branches ?? []).flatMap((branch) => branch.branchDevices ?? []),
      ].map((node) => node.id)))
    }
  }
  // Only cables into, or out of, a circuit's own symbols name what can be missing; any other key counts as there.
  const exists = (anchor: string) => {
    const [, circuitId, node] = /^circuit:([^:]+):(?:out-of|into:[^:]+):([^:]+):[^:]+$/.exec(anchor) ?? []
    if (!circuitId || !node) return true
    const nodes = nodesByCircuit.get(circuitId)
    return !!nodes && (nodes.has(node) || protections.has(node))
  }
  const isGone = (target: ClampTarget | null) => !!target && !target.anchors.some(exists)
  for (const { meter } of targeted)
    coilsWithoutCable.set(meter, getClampTargets(meter.energyMeterProps).slice(0, meter.energyMeterProps?.clampCoils ?? 1).filter(isGone).length)
}

function getParkedCoilCount(meter: Meter): number {
  if (!isClampMeter(meter)) return 0
  const count = meter.energyMeterProps?.clampCoils ?? 1
  return count - getClampTargets(meter.energyMeterProps).slice(0, count).filter(Boolean).length +
    (coilsWithoutCable.get(meter) ?? 0)
}

/** How far the topmost waiting coil hangs above the meter's own row; 0 for one coil or none. */
export function getParkedCoilsRise(meter: Meter): number {
  return Math.max(0, getParkedCoilCount(meter) - 1) * PARKED_PITCH
}

/** How far the waiting coils reach right of the meter's centre; 0 when every coil is on a cable. */
export function getParkedCoilsReach(meter: Meter): number {
  return getParkedCoilCount(meter) > 0
    ? getWireInsets('endpoint', 'energy_meter').right + PARKED_STEM + PARKED_BRANCH + CLAMP_COIL_RADIUS.across + PARKED_CLEARANCE
    : 0
}
