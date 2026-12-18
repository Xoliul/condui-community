/**
 * Core colours of a cable (IEC 60757 codes) and the pure resolver that derives them.
 * Design: apps/app/docs/context/future/conductor-colours.md.
 *
 * Pure on purpose: no import from `lib/junction`, components or the phase model, so the
 * junction editor, the one-wire and the properties panel (and Community) share one resolver and
 * `controlCableCores` can import it without a cycle. The phases come from
 * `conductorColourPhases.ts`; callers without a stored run pass `deriveSeedConductors(cable)`.
 *
 * Numbered cores: the code is `BK` (black, printed number) or `NC` (no known colour, neutral
 * grey, printed number) and the resolved core carries `number`. Only `colourCode` is stored; the
 * number always follows the core's position among the non-PE cores.
 */
import type { CableSpec } from '@/types/schema'
import type { WireConductor } from '@/types/projectV2'
import type { CoreScheme } from '@/types/coreScheme'
import type { WireConductorColour } from '@/types/wireSegmentDerived'

/* ---------------------------------- palette ---------------------------------- */

export const CONDUCTOR_COLOUR_HEX: Readonly<Record<string, string>> = {
  BK: '#1f1f1f', BN: '#8b5a2b', GY: '#8b95a5', BU: '#3b6fd8', GN: '#3f9b4a', YE: '#e3c62b',
  WH: '#f5f5f4', PK: '#f0a0c0', RD: '#d23b3b', VT: '#7c3aed', OG: '#e8842c', LGN: '#8fd46a',
  TQ: '#2aa7a0',
}
/** Fill of a numbered core without a known colour. */
export const NO_COLOUR_HEX = '#b4bcc8'
export const NO_COLOUR_CODE = 'NC'
export const PROTECTIVE_EARTH_CODE = 'GNYE'

/** English names for tooltips and accessible names; the UI localises them later. */
export const CONDUCTOR_COLOUR_NAME: Readonly<Record<string, string>> = {
  BK: 'Black', BN: 'Brown', GY: 'Grey', BU: 'Blue', GN: 'Green', YE: 'Yellow', WH: 'White',
  PK: 'Pink', RD: 'Red', VT: 'Violet', OG: 'Orange', LGN: 'Light green', TQ: 'Turquoise',
}

/** Base colours offered when choosing a core colour. Green-yellow is never offered. */
export const SELECTABLE_BASE_COLOURS: readonly string[] = [
  'BK', 'BN', 'RD', 'OG', 'YE', 'GN', 'LGN', 'TQ', 'BU', 'VT', 'GY', 'WH', 'PK',
]

const BASE_PATTERN = /LGN|BK|BN|GY|BU|GN|YE|WH|PK|RD|VT|OG|TQ/g

export interface ParsedConductorColour {
  base: string
  /** Ring colour of a two-colour core; for green-yellow, `YE`. */
  ring?: string
}

/** `LGN` is matched before `GN`, and `GNYE` is green with a yellow ring, never green and yellow cores. */
export function parseConductorColourCode(code: string): ParsedConductorColour | undefined {
  const parts = code.match(BASE_PATTERN)
  if (!parts || parts.join('') !== code || parts.length > 2) return undefined
  if (parts.length === 2 && parts[0] === parts[1]) return undefined
  return parts[1] ? { base: parts[0]!, ring: parts[1] } : { base: parts[0]! }
}

export function isProtectiveEarthCode(code: string | undefined): boolean {
  return code === PROTECTIVE_EARTH_CODE
}

/** A code a user may author: any one- or two-colour code. `NC` is derived only. */
export function isKnownConductorColourCode(code: string): boolean {
  return parseConductorColourCode(code) !== undefined
}

/** Joins a base and an optional ring into a code; undefined when the pair is not allowed. */
export function conductorColourCode(base: string, ring?: string): string | undefined {
  if (!ring || ring === base) return isKnownConductorColourCode(base) ? base : undefined
  const code = `${base}${ring}`
  if (code === PROTECTIVE_EARTH_CODE) return undefined
  return parseConductorColourCode(code) ? code : undefined
}

/** One hex for a plain core, two (base, ring) for a two-colour core. Numbered cores are black or grey. */
export function conductorColourFills(code: string): string[] {
  if (code === NO_COLOUR_CODE) return [NO_COLOUR_HEX]
  const parsed = parseConductorColourCode(code)
  if (!parsed) return [NO_COLOUR_HEX]
  const base = CONDUCTOR_COLOUR_HEX[parsed.base]!
  return parsed.ring ? [base, CONDUCTOR_COLOUR_HEX[parsed.ring]!] : [base]
}

/** CSS background for a chip: solid, or a 135deg split for a two-colour core. */
export function conductorColourBackground(code: string): string {
  const fills = conductorColourFills(code)
  return fills.length > 1
    ? `linear-gradient(135deg, ${fills[0]} 50%, ${fills[1]} 50%)`
    : fills[0]!
}

export function conductorColourName(code: string, number?: number): string {
  if (code === NO_COLOUR_CODE) return number ? `No colour, ${number}` : 'No colour'
  if (code === PROTECTIVE_EARTH_CODE) return 'Green-yellow'
  const parsed = parseConductorColourCode(code)
  if (!parsed) return code
  const name = [parsed.base, parsed.ring].filter(Boolean).map((part) => CONDUCTOR_COLOUR_NAME[part!] ?? part).join(' / ')
  return number ? `${name}, ${number}` : name
}

function luminance(hex: string): number {
  const channel = (offset: number) => parseInt(hex.slice(offset, offset + 2), 16) / 255
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5)
}

/** Outline that keeps a swatch visible: dark on pale colours, a light slate on dark ones. */
export function conductorColourOutline(code: string): string {
  const fills = conductorColourFills(code)
  if (fills.some((hex) => luminance(hex) > 0.8)) return '#475569'
  if (fills.every((hex) => luminance(hex) < 0.2)) return '#94a3b8'
  return '#64748b'
}

/* ---------------------------------- schemes ---------------------------------- */

const CONTROL_CABLE_KINDS: ReadonlySet<string> = new Set(['LiYY', 'SVV', 'JYSTY'])
const POWER_KINDS: ReadonlySet<string> = new Set(['XVB', 'XGB', 'EXVB', 'H07RN-F', 'NYM-J', 'NYY-J', 'NYFAZ'])
const LOOSE_KINDS: ReadonlySet<string> = new Set(['VOB', 'VOBst', 'H07V-K'])
const DC_SINGLE_CORE_KINDS: ReadonlySet<string> = new Set(['battery-cable', 'Solar', 'PV1-F', 'H1Z2Z2-K', 'twinflex'])
const OPEN_SCHEMES: ReadonlySet<CoreScheme> = new Set<CoreScheme>([
  'din47100', 'svv', 'knx', 'loxone-tree', 't568a', 't568b', 'numbered',
])

export function isControlCableKind(kind: CableSpec['kind'] | undefined): boolean {
  return !!kind && CONTROL_CABLE_KINDS.has(kind)
}

const DIN_47100 = [
  'WH', 'BN', 'GN', 'YE', 'GY', 'PK', 'BU', 'RD', 'BK', 'VT', 'GYPK', 'RDBU', 'WHGN', 'BNGN', 'WHYE', 'YEBN',
  'WHGY', 'GYBN', 'WHPK', 'PKBN', 'WHBU', 'BNBU', 'WHRD', 'BNRD', 'WHBK',
]
const SVV_CODES = [
  'WH', 'BU', 'RD', 'YE', 'GY', 'GN', 'OG', 'VT', 'BK', 'BN', 'BUBK', 'WHBK', 'RDBK', 'YEBK', 'GNBK', 'LGN',
]
const SCHEME_CODES: Readonly<Partial<Record<CoreScheme, readonly string[]>>> = {
  din47100: DIN_47100,
  svv: SVV_CODES,
  knx: ['RD', 'BK', 'YE', 'WH'],
  'loxone-tree': ['GN', 'WHGN', 'OG', 'WHOG', 'OG', 'WHOG'],
  t568b: ['WHOG', 'OG', 'WHGN', 'BU', 'WHBU', 'GN', 'WHBN', 'BN'],
  t568a: ['WHGN', 'GN', 'WHOG', 'BU', 'WHBU', 'OG', 'WHBN', 'BN'],
}
const JYSTY_PAIRS = ['RD', 'BK', 'WH', 'YE']
/** Power cables by total cores and PE (`3G` = three cores with PE). Anything else is numbered. */
const POWER_FACTORY: Readonly<Record<string, readonly string[]>> = {
  '2': ['BU', 'BN'], '3': ['BN', 'BK', 'GY'], '3G': ['BN', 'BU', 'GNYE'],
  '4': ['BN', 'BK', 'GY', 'BU'], '4G': ['BN', 'BK', 'GY', 'GNYE'], '5G': ['BN', 'BK', 'GY', 'BU', 'GNYE'],
}
const POWER_FACTORY_BLUE: Readonly<Record<string, readonly string[]>> = {
  '3': ['BU', 'BN', 'BK'], '4G': ['BN', 'BK', 'BU', 'GNYE'],
}
const LOOSE_BY_LABEL: Readonly<Record<string, string>> = {
  L1: 'BN', L2: 'BK', L3: 'GY', Lsw: 'BK', N: 'BU', PE: PROTECTIVE_EARTH_CODE, '+': 'RD', '−': 'BK',
}
const LOOSE_SPARE_POOL = ['BK', 'GY', 'BN', 'BU']

function totalCores(cable: Pick<CableSpec, 'conductors'>): number {
  return Math.max(0, Math.floor(cable.conductors || 0))
}

function isBusbarCable(cable: Pick<CableSpec, 'kind' | 'customKind'>): boolean {
  return cable.kind === 'other' && cable.customKind?.toLowerCase() === 'busbar'
}

/** Schemes this cable can follow besides its default. Unavailable schemes are ignored by the resolver. */
export function availableCoreSchemes(
  cable: Pick<CableSpec, 'kind' | 'conductors' | 'hasPE' | 'customKind'>
): CoreScheme[] {
  if (isBusbarCable(cable)) return []
  if (cable.kind === 'other') return ['din47100', 'svv', 'knx', 'loxone-tree', 't568b', 't568a', 'numbered']
  if (cable.kind === 'SVV') return ['din47100', 'numbered']
  if (cable.kind === 'LiYY') return ['svv', 'numbered']
  if (cable.kind === 'JYSTY') return ['din47100', 'knx', 'numbered']
  if (POWER_KINDS.has(cable.kind)) {
    const key = `${totalCores(cable)}${cable.hasPE ? 'G' : ''}`
    return POWER_FACTORY_BLUE[key] ? ['hd308-blue'] : []
  }
  return []
}

function activeScheme(cable: CableSpec): CoreScheme | undefined {
  return cable.coreScheme && availableCoreSchemes(cable).includes(cable.coreScheme) ? cable.coreScheme : undefined
}

/**
 * Whether the cable's cores are free (numbered control cores wired to whatever is needed) instead
 * of phase, neutral and earth: control cables, and an `other` cable that follows a colour scheme.
 */
export function hasOpenCores(cable: Pick<CableSpec, 'kind' | 'coreScheme'>): boolean {
  if (isControlCableKind(cable.kind)) return true
  return cable.kind === 'other' && !!cable.coreScheme && OPEN_SCHEMES.has(cable.coreScheme)
}

/* ---------------------------------- slots ---------------------------------- */

interface Slot {
  code: string
  number?: number
}

const numbered = (count: number, code = 'BK'): Slot[] =>
  Array.from({ length: count }, (_, index) => ({ code, number: index + 1 }))

/** A DIN 47100 colour no earlier slot used, and not black; numbered with no colour once they run out. */
function continueSlots(slots: Slot[], upTo: number): Slot[] {
  const used = new Set(slots.map((slot) => slot.code))
  const pool = DIN_47100.filter((code) => !used.has(code) && !code.includes('BK'))
  const result = [...slots]
  while (result.length < upTo) {
    const code = pool.shift()
    result.push(code ? { code } : { code: NO_COLOUR_CODE, number: result.length + 1 })
  }
  return result
}

/** Colours of `count` free cores in order, following the cable's scheme and then continuing it. */
function openSlots(cable: CableSpec, count: number): Slot[] {
  const scheme = activeScheme(cable)
  if (scheme === 'numbered') return numbered(count)
  const list = scheme
    ? SCHEME_CODES[scheme]
    : cable.kind === 'SVV' ? SVV_CODES
      : cable.kind === 'LiYY' ? DIN_47100
        // JYSTY colours are confirmed for two pairs only; other counts stay numbered.
        : cable.kind === 'JYSTY' && count === 4 ? JYSTY_PAIRS
          : undefined
  if (!list) return numbered(count, NO_COLOUR_CODE)
  return continueSlots(list.map((code) => ({ code })), count).slice(0, count)
}

/** Slots of a non-open cable in factory order, PE included at its place (always last). */
function powerSlots(cable: CableSpec): Slot[] {
  const total = totalCores(cable)
  const pe = cable.hasPE ? 1 : 0
  const key = `${total}${pe ? 'G' : ''}`
  const table = activeScheme(cable) === 'hd308-blue' ? POWER_FACTORY_BLUE : POWER_FACTORY
  const row = table[key] ?? POWER_FACTORY[key]
  if (row) return row.map((code) => ({ code }))
  // A bigger cable of our own making continues the power colours; a real one has numbered black cores.
  const slots = cable.kind === 'other'
    ? continueSlots(['BN', 'BK', 'GY', 'BU'].map((code) => ({ code })), total - pe).slice(0, Math.max(0, total - pe))
    : numbered(Math.max(0, total - pe))
  return pe ? [...slots, { code: PROTECTIVE_EARTH_CODE }] : slots
}

/** A colour no core of the cable has yet, never black; undefined once the colours run out. */
export function unusedCoreColour(used: ReadonlySet<string>): string | undefined {
  return DIN_47100.find((code) => !used.has(code) && !code.includes('BK'))
}

/* ---------------------------------- resolver ---------------------------------- */

export interface ResolvedConductorColour {
  id?: string
  /** IEC 60757 code, `NC` for a numbered core without a known colour. */
  code: string
  /** Function (`L1`, `N`, `PE`, `+`), authored label or printed number; empty for a spare core. */
  label: string
  /** Printed number of a numbered core. */
  number?: number
  /** True when the colour comes from `WireConductor.colourCode`. */
  authored: boolean
}

export interface ResolveConductorColoursInput {
  cable: CableSpec
  /** Required: callers without a stored run pass `deriveSeedConductors(cable)`. */
  conductors: readonly WireConductor[]
  /** Effective phases of the wire: `L1`, `L2`, `L3`, `N`, or `+`, `−` for DC (`conductorColourPhases.ts`). */
  phases: readonly string[]
  /** When true the stored functions are authoritative and name the cores instead of the phases. */
  conductorsOverridden?: boolean
  medium?: 'cable' | 'busbar'
  /** A separately drawn leg: `PE` keeps the earth core, `active` everything else. */
  conductorRole?: 'active' | 'PE'
}

function labelOf(conductor: WireConductor): string {
  return conductor.function === 'spare' ? '' : conductor.function
}

function deriveLabels(input: ResolveConductorColoursInput): string[] {
  const { conductors, phases, conductorsOverridden } = input
  const lines = phases.filter((phase) => phase !== 'N' && phase !== 'PE')
  const neutral = phases.includes('N')
  let next = 0
  // A cable without a blue core (4G) on a circuit with a neutral: the neutral takes the next free core.
  if (neutral && !conductors.some((conductor) => conductor.function === 'N')) lines.push('N')
  let neutralUsed = false
  let ordinal = 0
  return conductors.map((conductor) => {
    if (conductor.function === 'PE') return 'PE'
    if (conductor.function === 'ctrl' || conductor.function === 'sig') {
      ordinal += 1
      return conductor.marking ?? String(ordinal)
    }
    if (conductorsOverridden) return labelOf(conductor)
    if (conductor.function === 'N' && neutral && !neutralUsed) {
      neutralUsed = true
      return 'N'
    }
    return lines[next++] ?? ''
  })
}

function deriveCodes(input: ResolveConductorColoursInput, labels: readonly string[]): Slot[] {
  const { cable, conductors } = input
  const peAt = (index: number) => conductors[index]!.function === 'PE'
  const cores = conductors.length - conductors.filter((conductor) => conductor.function === 'PE').length

  if (hasOpenCores(cable)) {
    const slots = openSlots(cable, cores)
    let at = 0
    return conductors.map((_, index) => (peAt(index) ? { code: PROTECTIVE_EARTH_CODE } : slots[at++]!))
  }

  // Loose conductors and DC leads follow the label: + red and − black, L1 brown, L2 black ...
  if (LOOSE_KINDS.has(cable.kind) || DC_SINGLE_CORE_KINDS.has(cable.kind)) {
    const used = new Set(labels.map((label) => LOOSE_BY_LABEL[label]).filter(Boolean))
    const pool = LOOSE_SPARE_POOL.filter((code) => !used.has(code))
    return labels.map((label, index) => {
      if (peAt(index)) return { code: PROTECTIVE_EARTH_CODE }
      const code = LOOSE_BY_LABEL[label]
      return { code: code && label ? code : pool.shift() ?? 'BK' }
    })
  }

  // Multicore: the cable owns the colours; PE takes green-yellow, the first N position blue.
  const remaining = powerSlots(cable)
  const take = (code: string) => {
    const at = remaining.findIndex((slot) => slot.code === code)
    return at < 0 ? undefined : remaining.splice(at, 1)[0]
  }
  const result: Array<Slot | undefined> = conductors.map(() => undefined)
  conductors.forEach((conductor, index) => {
    if (conductor.function === 'PE') {
      take(PROTECTIVE_EARTH_CODE)
      result[index] = { code: PROTECTIVE_EARTH_CODE }
    }
  })
  const neutralAt = conductors.findIndex((conductor) => conductor.function === 'N')
  if (neutralAt >= 0 && remaining.some((slot) => slot.code === 'BU')) result[neutralAt] = take('BU')
  return result.map((slot) => slot ?? remaining.shift() ?? { code: NO_COLOUR_CODE })
}

export function resolveConductorColours(input: ResolveConductorColoursInput): ResolvedConductorColour[] {
  const { cable, conductors } = input
  if (input.medium === 'busbar' || isBusbarCable(cable) || conductors.length === 0) return []
  const labels = deriveLabels(input)
  const slots = deriveCodes(input, labels)
  // The neutral sits on the blue core whenever the cable has a free one (4G with blue, one phase).
  const neutral = labels.indexOf('N')
  const blue = slots.findIndex((slot, index) => slot.code === 'BU' && labels[index] === '')
  if (neutral >= 0 && blue >= 0 && slots[neutral]!.code !== 'BU') {
    labels[blue] = 'N'
    labels[neutral] = ''
  }
  const resolved = conductors.map((conductor, index): ResolvedConductorColour => {
    const slot = slots[index]!
    const authored = conductor.function !== 'PE' && conductor.colourCode !== undefined &&
      isKnownConductorColourCode(conductor.colourCode) && conductor.colourCode !== PROTECTIVE_EARTH_CODE
    return {
      ...(conductor.id ? { id: conductor.id } : {}),
      code: authored ? conductor.colourCode! : slot.code,
      label: conductor.marking ?? labels[index]!,
      ...(slot.number !== undefined ? { number: slot.number } : {}),
      authored,
    }
  })
  if (input.conductorRole === 'PE') return resolved.filter((_, index) => conductors[index]!.function === 'PE')
  if (input.conductorRole === 'active') return resolved.filter((_, index) => conductors[index]!.function !== 'PE')
  return resolved
}

/** Colours exactly as the derived segment field carries them. */
export function toWireConductorColours(resolved: readonly ResolvedConductorColour[]): WireConductorColour[] {
  return resolved.map(({ code, label, number }) => ({ code, label, ...(number !== undefined ? { number } : {}) }))
}

/** Derived colour of every core as if nothing were authored: the baseline an authored code is compared with. */
export function resolveDerivedConductorCodes(input: ResolveConductorColoursInput): string[] {
  return resolveConductorColours({
    ...input,
    conductors: input.conductors.map(({ colourCode: _colourCode, ...rest }) => rest),
    conductorRole: undefined,
  }).map((core) => core.code)
}

export function hasAuthoredConductorColours(conductors: readonly WireConductor[]): boolean {
  return conductors.some((conductor) => conductor.colourCode !== undefined)
}
