/**
 * Conductor colours of a TRiK cable: `<Leiding><GeleiderKleuren><GeleiderKleur>` entries (ordered),
 * each with `KleurTekst` (`Br`, `Ge/Gr`, `Or/Wi`), `Kleur1Int` / `Kleur2Int` (signed ARGB, the second
 * may be nil) and an optional `Functie`. The list is loose: it may disagree with `AantalGeleiders`,
 * which may also be missing. Design: apps/app/docs/context/future/conductor-colours.md.
 */
import type { WireConductor } from '@/types/projectV2'
import type { CableSpec } from '@/types/schema'
import { hasOpenCores, isKnownConductorColourCode, PROTECTIVE_EARTH_CODE } from '@/lib/wires/conductorColours'
import type { CoreEdit } from '@/lib/wires/coreColourEdits'
import { parseBooleanJaNee, parseNumber, type TrikRiserCable } from '@/lib/import/trik/shared'

export type TrikCoreColour = {
  /** IEC 60757 code; `OGWH` is orange with a white ring. */
  code: string
  /** TRiK's `Functie` (`+24V`, `GND`, `LINK`), stored as the core's marking. */
  marking?: string
}

/** What a Leiding with colours says about its cable, as written in the file. */
export type TrikCableAttributes = {
  kind?: string
  sectionMm2?: number
  conductors?: number
  hasPe?: boolean
}

const MAX_MARKING_LENGTH = 32

/** Trikker's colour names (also the Dutch abbreviations a user can type). */
const TEXT_TO_BASE: Readonly<Record<string, string>> = {
  zw: 'BK', zwart: 'BK', gri: 'GY', grijs: 'GY', wi: 'WH', wit: 'WH', br: 'BN', bruin: 'BN',
  bl: 'BU', blauw: 'BU', libl: 'BU', lichtblauw: 'BU', ge: 'YE', geel: 'YE', gr: 'GN', groen: 'GN',
  ro: 'RD', rood: 'RD', or: 'OG', oranje: 'OG', pa: 'VT', paars: 'VT', rz: 'PK', roze: 'PK',
  tu: 'TQ', turkoois: 'TQ',
}

/** Trikker's colour table in the form it stores them (RGB). Used for export and for the nearest-colour fallback. */
export const TRIK_COLOUR_TABLE: ReadonlyArray<{ code: string; text: string; rgb: number }> = [
  { code: 'BN', text: 'Br', rgb: 0xd2691e },
  { code: 'GY', text: 'Gri', rgb: 0xc0c0c0 },
  { code: 'BK', text: 'Zw', rgb: 0x000000 },
  { code: 'BU', text: 'Bl', rgb: 0x0000ff },
  { code: 'YE', text: 'Ge', rgb: 0xffff00 },
  { code: 'GN', text: 'Gr', rgb: 0x7cfc00 },
  { code: 'RD', text: 'Ro', rgb: 0xff0000 },
  { code: 'OG', text: 'Or', rgb: 0xffa500 },
  { code: 'WH', text: 'Wi', rgb: 0xffffff },
  { code: 'VT', text: 'Pa', rgb: 0x800080 },
  { code: 'PK', text: 'Rz', rgb: 0xffc0cb },
  { code: 'TQ', text: 'Tu', rgb: 0x40e0d0 },
]

const GREEN_YELLOW_TEXT = new Set(['ge/gr', 'gr/ge'])

function nearestBase(rgb: number): string {
  let best = TRIK_COLOUR_TABLE[0]!
  let bestDistance = Infinity
  for (const entry of TRIK_COLOUR_TABLE) {
    const distance = [16, 8, 0].reduce((sum, shift) => sum + (((rgb >> shift) & 0xff) - ((entry.rgb >> shift) & 0xff)) ** 2, 0)
    if (distance < bestDistance) {
      best = entry
      bestDistance = distance
    }
  }
  return best.code
}

/** The code a `KleurTekst` names, if it is one Trikker (or the project's language) knows. */
export function trikColourTextToCode(text: string | undefined): string | undefined {
  const normalized = text?.trim().toLowerCase().replace(/\s+/g, '')
  if (!normalized) return undefined
  if (GREEN_YELLOW_TEXT.has(normalized)) return PROTECTIVE_EARTH_CODE
  const parts = normalized.split('/')
  if (parts.length > 2) return undefined
  const bases = parts.map((part) => TEXT_TO_BASE[part])
  if (bases.some((base) => !base)) return undefined
  const [base, ring] = bases as [string, string | undefined]
  const code = ring && ring !== base ? `${base}${ring}` : base
  return isKnownConductorColourCode(code) ? code : undefined
}

function intsToCode(first: number | undefined, second: number | undefined): string | undefined {
  if (first === undefined) return undefined
  const base = nearestBase(first & 0xffffff)
  if (second === undefined) return base
  const ring = nearestBase(second & 0xffffff)
  if ((base === 'YE' && ring === 'GN') || (base === 'GN' && ring === 'YE')) return PROTECTIVE_EARTH_CODE
  const code = ring === base ? base : `${base}${ring}`
  return isKnownConductorColourCode(code) ? code : base
}

const childText = (element: Element, tag: string): string | undefined => {
  const child = Array.from(element.children).find((candidate) => candidate.tagName === tag)
  if (!child || child.getAttribute('xsi:nil') === 'true' || child.getAttribute('nil') === 'true') return undefined
  const text = child.textContent?.trim()
  return text ? text : undefined
}

const parseInteger = (text: string | undefined): number | undefined => {
  if (text === undefined) return undefined
  const value = Number(text)
  return Number.isInteger(value) ? value : undefined
}

/** The ordered colours of a Leiding's own `GeleiderKleuren`; undefined when it has none. */
export function parseTrikCoreColours(leiding: Element): TrikCoreColour[] | undefined {
  const list = Array.from(leiding.children).find((child) => child.tagName === 'GeleiderKleuren')
  if (!list) return undefined
  const cores: TrikCoreColour[] = []
  for (const entry of Array.from(list.children).filter((child) => child.tagName === 'GeleiderKleur')) {
    const code = trikColourTextToCode(childText(entry, 'KleurTekst')) ??
      intsToCode(parseInteger(childText(entry, 'Kleur1Int')), parseInteger(childText(entry, 'Kleur2Int')))
    if (!code) continue
    const marking = childText(entry, 'Functie')?.slice(0, MAX_MARKING_LENGTH)
    cores.push({ code, ...(marking ? { marking } : {}) })
  }
  return cores.length > 0 ? cores : undefined
}

/** The cable a Leiding with colours describes: its attributes and its colours. Undefined without colours. */
export function readTrikLeidingCable(leiding: Element): (TrikRiserCable & { cores: TrikCoreColour[] }) | undefined {
  const cores = parseTrikCoreColours(leiding)
  if (!cores) return undefined
  const attribute = (name: string) => leiding.getAttribute(name)
  return {
    cores,
    kind: attribute('GeleiderType')?.trim() || undefined,
    sectionMm2: parseNumber(attribute('GeleiderDoorsnede')),
    conductors: parseNumber(attribute('AantalGeleiders')),
    hasPe: parseBooleanJaNee(attribute('Beschermingsgeleider')),
    inTube: parseBooleanJaNee(attribute('InBuis')),
  }
}

export type PlannedTrikCable = {
  cable: CableSpec
  notices: TrikColourNotice[]
}

export type TrikColourNotice =
  | { kind: 'colour_count_differs'; colours: number; cores: number }
  | { kind: 'earth_colour_without_earth_core' }
  | { kind: 'colour_target_missing'; colours: number }
  | { kind: 'colour_without_core'; colours: number }

const hasEarthColour = (cores: readonly TrikCoreColour[]): boolean => cores.some((core) => core.code === PROTECTIVE_EARTH_CODE)

/**
 * The cable of a Leiding that has colours. A cable that imports as `other` (custom or missing type)
 * takes its core count from the colour list when the file gives none; it also gets a protective
 * earth when the list ends in green-yellow and the file does not say otherwise. A cable has exactly as
 * many colours as cores, so a list longer than the count in the file raises the count: no colour is
 * lost. Known kinds keep their cable; a mismatch is reported and what fits is applied.
 */
export function planTrikCableForColours(
  cable: CableSpec,
  own: Pick<TrikCableAttributes, 'conductors' | 'hasPe'>,
  cores: readonly TrikCoreColour[],
): PlannedTrikCable {
  const notices: TrikColourNotice[] = []
  const planned: CableSpec = { ...cable }
  const earth = hasEarthColour(cores)
  if (planned.kind === 'other' && (own.conductors === undefined || cores.length > own.conductors)) {
    planned.conductors = cores.length
    if (own.hasPe === undefined) planned.hasPE = earth
  } else if (own.hasPe === undefined && earth && cores.length === planned.conductors) {
    // The list fills every core and ends in green-yellow: the cable has an earth core.
    planned.hasPE = true
  }
  const total = Math.max(0, Math.floor(planned.conductors || 0))
  if (planned.kind !== 'other' && cores.length !== total) notices.push({ kind: 'colour_count_differs', colours: cores.length, cores: total })
  if (earth && !planned.hasPE) notices.push({ kind: 'earth_colour_without_earth_core' })
  return { cable: planned, notices }
}

/**
 * The colour edits that place a Leiding's list on the run's cores. Every core takes the colour at
 * its place in the file, except on a known multicore cable whose list fills every core: there
 * green-yellow goes to the earth core and blue to the neutral, the rest in file order. Colours that
 * cannot be placed (green-yellow without an earth core, entries beyond the cores) are left out.
 */
export function trikCoreColourEdits(
  cores: readonly TrikCoreColour[],
  conductors: readonly Pick<WireConductor, 'function'>[],
  cable: Pick<CableSpec, 'kind' | 'coreScheme'>,
): { edits: CoreEdit[]; unplaced: number } {
  let placed = 0
  const positionOf = (fn: WireConductor['function']) => conductors.findIndex((conductor) => conductor.function === fn)
  const earthAt = positionOf('PE')
  const free = conductors.flatMap((conductor, index) => (conductor.function === 'PE' ? [] : [index]))
  const edits: CoreEdit[] = []
  const place = (position: number, core: TrikCoreColour) => {
    placed += 1
    if (core.code === PROTECTIVE_EARTH_CODE) {
      if (core.marking) edits.push({ position, marking: core.marking })
      return
    }
    edits.push({ position, colourCode: core.code, ...(core.marking ? { marking: core.marking } : {}) })
  }
  const inFileOrder = (list: readonly TrikCoreColour[], positions: readonly number[]) =>
    list.forEach((core, index) => {
      const position = positions[index]
      if (position !== undefined) place(position, core)
    })

  const fillsEveryCore = cores.length === conductors.length
  const open = cable.kind === 'other' || hasOpenCores({ kind: cable.kind, coreScheme: cable.coreScheme })
  if (open) {
    // Pure file order over all cores; green-yellow only fits where the earth core sits.
    cores.forEach((core, index) => {
      if (index >= conductors.length) return
      if (core.code === PROTECTIVE_EARTH_CODE && index !== earthAt) return
      if (core.code !== PROTECTIVE_EARTH_CODE && index === earthAt) return
      place(index, core)
    })
    return { edits, unplaced: cores.length - placed }
  }
  const earthEntry = cores.findIndex((core) => core.code === PROTECTIVE_EARTH_CODE)
  const rest = cores.filter((_, index) => index !== earthEntry)
  if (earthEntry >= 0 && earthAt >= 0) place(earthAt, cores[earthEntry]!)
  const neutralAt = positionOf('N')
  const blueEntry = fillsEveryCore ? rest.findIndex((core) => core.code === 'BU') : -1
  const positions = [...free]
  if (blueEntry >= 0 && neutralAt >= 0) {
    place(neutralAt, rest[blueEntry]!)
    rest.splice(blueEntry, 1)
    positions.splice(positions.indexOf(neutralAt), 1)
  }
  inFileOrder(rest, positions)
  return { edits, unplaced: cores.length - placed }
}
