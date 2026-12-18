/**
 * Editing the authored colour and label of single cores of a wire run. Colours are stored only
 * where they differ from what the cable derives (`conductorColours.ts`); editing never sets
 * `conductorsOverridden`, which would freeze the cores' functions.
 */
import type { WireConductor, WireRun } from '@/types/projectV2'
import {
  PROTECTIVE_EARTH_CODE,
  hasOpenCores,
  isKnownConductorColourCode,
  resolveConductorColours,
  resolveDerivedConductorCodes,
  unusedCoreColour,
  type ResolvedConductorColour,
  type ResolveConductorColoursInput,
} from './conductorColours'

/** One edit of the core at `position` (index in the run's conductor list). `null` clears. */
export interface CoreEdit {
  position: number
  colourCode?: string | null
  marking?: string | null
  /**
   * Set the colour exactly, without swapping with the core that holds it. For edits that rebuild
   * the whole list (an import), where the cores are arranged one by one.
   */
  exact?: boolean
}

export class CoreEditError extends Error {
  constructor(readonly code: string, message: string) {
    super(message)
    this.name = 'CoreEditError'
  }
}

const MAX_MARKING_LENGTH = 32

function inputOf(run: WireRun, phases: readonly string[]): ResolveConductorColoursInput {
  return {
    cable: run.cable,
    conductors: run.conductors,
    phases,
    conductorsOverridden: run.conductorsOverridden,
    medium: run.medium,
  }
}

function withoutColour({ colourCode: _colourCode, ...rest }: WireConductor): WireConductor {
  return rest
}

/** Cable kind or colour scheme changed: no authored colour of the old cable means anything now. */
export function dropAuthoredColours(run: WireRun): void {
  if (run.conductors.some((conductor) => conductor.colourCode !== undefined))
    run.conductors = run.conductors.map(withoutColour)
}

/**
 * Keeps the stored colours honest after the cores changed: a code equal to the derived one is not
 * stored, a PE core never carries one, and an authored colour that would give two cores of a
 * multicore the same colour is dropped (numbered cores share theirs by design).
 */
export function normaliseAuthoredColours(run: WireRun, phases: readonly string[]): void {
  if (!run.conductors.some((conductor) => conductor.colourCode !== undefined)) return
  const derived = resolveDerivedConductorCodes(inputOf(run, phases))
  run.conductors = run.conductors.map((conductor, index) =>
    conductor.colourCode !== undefined &&
    (conductor.function === 'PE' || !isKnownConductorColourCode(conductor.colourCode) ||
      conductor.colourCode === derived[index])
      ? withoutColour(conductor)
      : conductor
  )
  // Loose pairs and custom lists may well hold the same colour twice.
  if (run.cable.kind === 'other' || hasOpenCores(run.cable)) return
  for (let index = run.conductors.length - 1; index >= 0; index -= 1) {
    if (run.conductors[index]!.colourCode === undefined) continue
    const resolved = resolveConductorColours(inputOf(run, phases))
    const mine = resolved[index]!
    if (mine.number !== undefined) continue
    const clashes = resolved.some((other, at) =>
      at !== index && other.number === undefined && other.code === mine.code &&
      run.conductors[at]!.function !== 'PE')
    if (clashes)
      run.conductors = run.conductors.map((conductor, at) => (at === index ? withoutColour(conductor) : conductor))
  }
}

/** The colours the run's cores show now; taken before the cable changes. */
export function shownCoreColours(run: WireRun, phases: readonly string[]): ResolvedConductorColour[] {
  return resolveConductorColours(inputOf(run, phases))
}

/**
 * A control or `other` cable got more or fewer cores (a power cable of another size is another
 * product with its own order). Without chosen colours the cable's own order decides. With chosen colours the remaining cores keep what they showed, and an added core takes its own colour,
 * or an unused one when another core already has that.
 */
export function keepShownColours(
  run: WireRun,
  before: readonly WireConductor[],
  shown: readonly ResolvedConductorColour[],
  phases: readonly string[]
): void {
  if (run.cable.kind !== 'other' && !hasOpenCores(run.cable)) return
  if (!before.some((conductor) => conductor.colourCode !== undefined) || shown.length !== before.length) return
  const kept = shown.filter((_, index) => before[index]!.function !== 'PE')
  const own = resolveConductorColours(inputOf({ ...run, conductors: run.conductors.map(withoutColour) }, phases))
  const used = new Set(kept.map((core) => core.code))
  let ordinal = 0
  run.conductors = run.conductors.map((conductor, index) => {
    const bare = withoutColour(conductor)
    if (conductor.function === 'PE') return bare
    const previous = kept[ordinal++]
    if (previous) return isKnownConductorColourCode(previous.code) && (previous.authored || previous.number === undefined)
      ? { ...bare, colourCode: previous.code } : bare
    const derived = own[index]!
    if (derived.number !== undefined) return bare
    const code = used.has(derived.code) ? unusedCoreColour(used) ?? derived.code : derived.code
    used.add(code)
    return { ...bare, colourCode: code }
  })
}

/** Applies core edits in order. Throws {@link CoreEditError} for anything not allowed. */
export function applyCoreEdits(run: WireRun, edits: readonly CoreEdit[], phases: readonly string[]): void {
  if (run.medium === 'busbar') throw new CoreEditError('busbar_has_no_cores', 'A busbar has no cores to colour')
  for (const edit of edits) {
    const count = run.conductors.length
    if (!Number.isInteger(edit.position) || edit.position < 0 || edit.position >= count)
      throw new CoreEditError('core_position_out_of_range',
        `Core position ${edit.position} does not exist: this cable has ${count} cores (0 to ${count - 1})`)
    const at = edit.position
    const core = run.conductors[at]!
    const next: WireConductor = { ...core }
    if ('colourCode' in edit) {
      const code = edit.colourCode
      if (code === null || code === undefined) delete next.colourCode
      else if (!isKnownConductorColourCode(code))
        throw new CoreEditError('unknown_colour_code', `Unknown colour code "${code}"`)
      else if (core.function === 'PE') {
        if (code !== PROTECTIVE_EARTH_CODE)
          throw new CoreEditError('protective_earth_colour', 'The protective earth core is always green-yellow (GNYE)')
        delete next.colourCode
      } else if (code === PROTECTIVE_EARTH_CODE)
        throw new CoreEditError('protective_earth_colour_on_active_core',
          'Green-yellow (GNYE) is reserved for the protective earth core')
      else {
        const resolved = resolveConductorColours(inputOf(run, phases))
        const mine = resolved[at]!
        // Choosing a colour another core holds swaps the two, so a cable never gets two brown cores by accident.
        const holder = mine.number === undefined && !edit.exact
          ? resolved.findIndex((other, index) => index !== at && other.number === undefined &&
            other.code === code && run.conductors[index]!.function !== 'PE')
          : -1
        if (holder >= 0)
          run.conductors = run.conductors.map((conductor, index) =>
            index === holder ? { ...conductor, colourCode: mine.code } : conductor)
        next.colourCode = code
      }
    }
    if ('marking' in edit) {
      const marking = edit.marking?.trim()
      if (marking && marking.length > MAX_MARKING_LENGTH)
        throw new CoreEditError('marking_too_long', `A core label is at most ${MAX_MARKING_LENGTH} characters`)
      if (marking) next.marking = marking
      else delete next.marking
    }
    run.conductors = run.conductors.map((conductor, index) => (index === at ? next : conductor))
  }
  normaliseAuthoredColours(run, phases)
}
