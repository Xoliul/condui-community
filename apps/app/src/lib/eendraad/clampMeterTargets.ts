/** Upkeep of the cable a clamp meter's coil points at, in project data. */
import type { Endpoint, Panel, TrunkDevice } from '@/types/schema'
import type { ClampTarget, EnergyMeterDeviceProps } from '@/types/energyMeter'
import type { ProjectV2 } from '@/types/projectV2'
import { getEditableProjectElectricalPanels, getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getSupplyTapsPanel } from '@/lib/supplyTaps/virtualPanel'
import { isClampMeter } from './clampMeter'

interface MeterEntry {
  meter: Endpoint | TrunkDevice
  kind: 'endpoint' | 'trunkDevice'
  panelId: string
  /** The code of the circuit the meter sits on. */
  circuitCode?: string
}

/**
 * The board a panel's drawings belong to: a supply-taps board is only a container, its taps are
 * drawn in the frame of the main panel that owns it.
 */
function drawingBoards(panels: Panel[]): Map<string, string> {
  const owners = new Map<string, string>()
  for (const panel of walkPanels(panels)) {
    const taps = getSupplyTapsPanel(panel)
    if (taps) owners.set(taps.id, panel.id)
  }
  return owners
}

function collectMeters(panels: Panel[], include: (meter: Endpoint | TrunkDevice) => boolean): MeterEntry[] {
  const found: MeterEntry[] = []
  const owners = drawingBoards(panels)
  for (const panel of walkPanels(panels)) {
    const boardId = owners.get(panel.id) ?? panel.id
    for (const circuit of collectCircuits(panel)) {
      for (const meter of circuit.trunkDevices ?? [])
        if (include(meter)) found.push({ meter, kind: 'trunkDevice', panelId: boardId, circuitCode: circuit.code })
      for (const meter of circuit.endpoints)
        if (include(meter)) found.push({ meter, kind: 'endpoint', panelId: boardId, circuitCode: circuit.code })
    }
  }
  return found
}

export const collectClampMeters = (panels: Panel[]): MeterEntry[] => collectMeters(panels, isClampMeter)

/**
 * What to call the cable a coil is on when its lead is not drawn: the circuit it belongs to, or
 * `supply` for a feed. Undefined when the cable names neither.
 */
export function describeClampTarget(
  panels: Panel[],
  anchors: readonly string[]
): { name: string } | { supply: true } | undefined {
  const all = [...walkPanels(panels)]
  const circuits = new Map(all.flatMap((panel) => collectCircuits(panel).map((circuit) => [circuit.id, circuit] as const)))
  const names: string[] = []
  for (const anchor of anchors) {
    const circuit = circuits.get(/^circuit:([^:]+):/.exec(anchor)?.[1] ?? '')
    if (circuit?.code && !names.includes(circuit.code)) names.push(circuit.code)
    const protectionId = /:into:protection:([^:]+):/.exec(anchor)?.[1]
    const protection = protectionId ? all.flatMap((panel) => panel.protections ?? []).find((entry) => entry.id === protectionId) : undefined
    const label = protection?.circuits?.[0]?.code
    if (label && !names.includes(label)) names.push(label)
  }
  if (names.length) return { name: names.join(', ') }
  return anchors.some((anchor) => anchor.startsWith('feed:')) ? { supply: true } : undefined
}

/** Most coils one meter reads. */
export const MAX_CLAMP_COILS = 32

/** The cable of each coil, by coil number. */
export function getClampTargets(props: EnergyMeterDeviceProps | undefined): (ClampTarget | null)[] {
  return props?.clampTargets ? [...props.clampTargets] : props?.clampTarget ? [props.clampTarget] : []
}

const collectTargeted = (panels: Panel[]): MeterEntry[] =>
  collectMeters(panels, (meter) => getClampTargets(meter.energyMeterProps).some(Boolean))

/** The clamp meter with this id, and whether cables with given anchors are on its board. */
export function findClampMeterOwner(panels: Panel[], meterId: string) {
  const entry = collectClampMeters(panels).find((candidate) => candidate.meter.id === meterId)
  if (!entry) return null
  const all = [...walkPanels(panels)]
  const owners = drawingBoards(panels)
  const circuitPanels = new Map(
    all.flatMap((panel) => collectCircuits(panel).map((circuit) => [circuit.id, owners.get(panel.id) ?? panel.id] as const))
  )
  const reaches = (anchors: string[]) =>
    anchors.every((anchor) => {
      const circuitId = /^circuit:([^:]+):/.exec(anchor)?.[1]
      if (circuitId) return circuitPanels.get(circuitId) === entry.panelId
      // Feeds, rails and earthing name their boards in the key; supply assembly keys name none.
      const named = all.filter((panel) => anchor.split(/[:<>]/).includes(panel.id))
      return !named.length || named.some((panel) => panel.id === entry.panelId)
    })
  return { ...entry, reaches }
}

/** The same cable under a new anchor key stays clamped. */
export function followClampTargetAnchors(project: ProjectV2, replacements: ReadonlyMap<string, string>): void {
  const moved = (target: ClampTarget | null | undefined) => !!target?.anchors.some((anchor) => replacements.has(anchor))
  const affected = collectTargeted(getProjectElectricalPanels(project)).some((entry) =>
    getClampTargets(entry.meter.energyMeterProps).some(moved)
  )
  if (!affected) return
  const follow = (target: ClampTarget) =>
    moved(target) ? { ...target, anchors: [...new Set(target.anchors.map((a) => replacements.get(a) ?? a))].sort() } : target
  for (const { meter } of collectTargeted(getEditableProjectElectricalPanels(project))) {
    const props = meter.energyMeterProps!
    if (props.clampTargets) props.clampTargets = props.clampTargets.map((t) => (t ? follow(t) : t))
    if (props.clampTarget) props.clampTarget = follow(props.clampTarget)
  }
}

/**
 * Meters in `next` whose target must go: a new copy still pointing at the original's cable, or a
 * meter switched back to direct.
 */
export function findStaleClampTargets(base: ProjectV2, next: ProjectV2): string[] {
  const targeted = collectTargeted(getProjectElectricalPanels(next))
  if (!targeted.length) return []
  const existing = new Set(collectClampMeters(getProjectElectricalPanels(base)).map((entry) => entry.meter.id))
  return targeted
    .filter((entry) => !isClampMeter(entry.meter) || !existing.has(entry.meter.id))
    .map((entry) => entry.meter.id)
}

export function clearClampTargets(project: ProjectV2, meterIds: string[]): void {
  for (const { meter } of collectTargeted(getEditableProjectElectricalPanels(project)))
    if (meterIds.includes(meter.id)) {
      delete meter.energyMeterProps!.clampTarget
      delete meter.energyMeterProps!.clampTargets
    }
}


/**
 * Commands that take one coil off a meter: later coils move down a number and the count drops by
 * one. The last coil cannot go, so it only comes off its cable.
 */
export function removeClampCoilInvocations(meterId: string, props: EnergyMeterDeviceProps | undefined, coil: number) {
  const count = props?.clampCoils ?? 1
  const targets = getClampTargets(props)
  if (count <= 1) return [{ id: 'electrical.setClampTarget', input: { meterId, coil: 0, target: null } }]
  return [
    ...Array.from({ length: count - 1 - coil }, (_, offset) => {
      const index = coil + offset
      return { id: 'electrical.setClampTarget', input: { meterId, coil: index, target: targets[index + 1] ?? null } }
    }),
    { id: 'electrical.setClampCoils', input: { meterId, coils: count - 1 } },
  ]
}

/** A clamp meter's settings by its id, or undefined. */
export function findClampMeterProps(project: ProjectV2, meterId: string): EnergyMeterDeviceProps | undefined {
  return collectClampMeters(getProjectElectricalPanels(project)).find((entry) => entry.meter.id === meterId)?.meter.energyMeterProps
}
