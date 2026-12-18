/**
 * What the core colour list shows and which edits its buttons make. Pure: the list and the picker
 * only render these rows and hand the returned changes to `properties.edit` as one edit, so every
 * button is a single undo step.
 */
import type { CableSpec } from '@/types/schema'
import type { WireConductor } from '@/types/projectV2'
import type { CoreScheme } from '@/types/coreScheme'
import type { CoreEdit } from '@/lib/wires/coreColourEdits'
import {
  PROTECTIVE_EARTH_CODE,
  availableCoreSchemes,
  conductorColourCode,
  hasOpenCores,
  isControlCableKind,
  parseConductorColourCode,
  resolveConductorColours,
} from '@/lib/wires/conductorColours'
import { deriveSeedConductors } from '@/lib/projectV2/wireRunSeed'

export interface CoreRow {
  position: number
  code: string
  /** Function (`L1`, `N`, `PE`), printed number or authored short label; empty for a spare core. */
  label: string
  number?: number
  authored: boolean
  /** The core carries an authored label (`marking`). */
  hasMarking: boolean
  isPE: boolean
  /** Control cores take a short label of their own. */
  labelEditable: boolean
}

export interface CoreColourSource {
  cable: CableSpec
  conductors: readonly WireConductor[]
  phases: readonly string[]
  conductorsOverridden?: boolean
}

/** Cores of the cable as the list shows them; a cable without a stored run shows its seed cores. */
export function buildCoreRows(source: CoreColourSource): CoreRow[] {
  const conductors = source.conductors.length ? source.conductors : deriveSeedConductors(source.cable)
  const resolved = resolveConductorColours({ ...source, conductors })
  return resolved.map((core, position) => {
    const conductor = conductors[position]!
    return {
      position,
      code: core.code,
      label: core.label,
      ...(core.number !== undefined ? { number: core.number } : {}),
      authored: core.authored,
      hasMarking: conductor.marking !== undefined,
      isPE: conductor.function === 'PE',
      labelEditable: conductor.function === 'ctrl' || conductor.function === 'sig',
    }
  })
}

/** Presets of the cable besides its default. Empty when the cable has no choice. */
export function presetChoices(cable: CableSpec): CoreScheme[] {
  return availableCoreSchemes(cable)
}

/** Cores of a preset with a natural length; the others keep the count the cable has. */
const PRESET_CORES: Partial<Record<CoreScheme, number>> = { knx: 4, 'loxone-tree': 4, t568a: 8, t568b: 8 }
const PRESET_NAME: Partial<Record<CoreScheme, string>> = {
  knx: 'KNX', 'loxone-tree': 'Loxone Tree', t568a: 'CAT T568A', t568b: 'CAT T568B',
}

/**
 * The cable after choosing a preset (`undefined` is Standard). An `other` cable that has no authored
 * cores yet also takes the preset's length and, when it has none, its name.
 */
export function cableWithPreset(
  cable: CableSpec,
  scheme: CoreScheme | undefined,
  hasAuthoredCores: boolean
): CableSpec {
  const { coreScheme: _previous, ...rest } = cable
  const next: CableSpec = scheme ? { ...rest, coreScheme: scheme } : rest
  if (cable.kind !== 'other' || !scheme || hasAuthoredCores) return next
  const cores = PRESET_CORES[scheme]
  if (cores) {
    next.conductors = cores
    next.hasPE = false
  }
  const name = PRESET_NAME[scheme]
  if (name && !next.customKind?.trim()) next.customKind = name
  return next
}

export function resetEdits(rows: readonly CoreRow[], position?: number): CoreEdit[] {
  return rows
    .filter((row) => (position === undefined ? row.authored || row.hasMarking : row.position === position))
    .map((row) => ({ position: row.position, colourCode: null, marking: null }))
}

/**
 * A free blue core on a circuit with a neutral that is not on blue: swapping puts the neutral on
 * blue. The swap is one colour edit, because choosing the colour another core holds exchanges them.
 */
export function neutralFixEdit(rows: readonly CoreRow[], phases: readonly string[]): CoreEdit[] | undefined {
  if (!phases.includes('N')) return undefined
  const neutral = rows.find((row) => row.label === 'N' && !row.isPE)
  const freeBlue = rows.find((row) => row.code === 'BU' && row.label === '' && !row.hasMarking && !row.isPE)
  if (!neutral || !freeBlue || neutral.code === 'BU') return undefined
  return [{ position: neutral.position, colourCode: 'BU' }]
}

/** Control and `other` cables may carry a ring colour; power cables get plain colours only. */
export function allowsRingColour(cable: CableSpec): boolean {
  return cable.kind === 'other' || isControlCableKind(cable.kind) || hasOpenCores(cable)
}

export function splitCode(code: string): { base?: string; ring?: string } {
  if (code === PROTECTIVE_EARTH_CODE) return {}
  const parsed = parseConductorColourCode(code)
  return parsed ? { base: parsed.base, ...(parsed.ring ? { ring: parsed.ring } : {}) } : {}
}

/** Code after picking a base (keeping the ring when it still fits) or a ring (`undefined` = none). */
export function pickedCode(current: string, pick: { base: string } | { ring: string | undefined }): string | undefined {
  const { base, ring } = splitCode(current)
  if ('base' in pick) return conductorColourCode(pick.base, ring) ?? pick.base
  return conductorColourCode(base ?? 'BK', pick.ring)
}
