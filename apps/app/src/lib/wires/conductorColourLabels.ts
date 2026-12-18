import { CONDUCTOR_COLOUR_NAME, NO_COLOUR_CODE, PROTECTIVE_EARTH_CODE, parseConductorColourCode } from './conductorColours'

/** The part of i18next's `t` these labels need, so layout, export and React callers can all pass theirs. */
export type ConductorColourTranslate = (key: string, fallback: string) => string

/** Localized short code of one colour (`BN` is `Br` in Dutch); two-colour cores join both with a slash. */
export function conductorColourAbbreviation(
  core: { code: string; number?: number },
  t: ConductorColourTranslate
): string {
  if (core.number !== undefined) return String(core.number)
  if (core.code === NO_COLOUR_CODE) return ''
  const short = (part: string) => t(`conductorColours.short.${part}`, part)
  // Installers read the earth core as yellow-green, the order Trikker prints.
  if (core.code === PROTECTIVE_EARTH_CODE) return `${short('YE')}/${short('GN')}`
  const parsed = parseConductorColourCode(core.code)
  if (!parsed) return core.code
  return parsed.ring ? `${short(parsed.base)}/${short(parsed.ring)}` : short(parsed.base)
}

/** Localized full name of a colour code, for tooltips, accessible names and the core list. */
export function conductorColourLocalName(
  core: { code: string; number?: number },
  t: ConductorColourTranslate
): string {
  const name = (part: string) => t(`conductorColours.name.${part}`, CONDUCTOR_COLOUR_NAME[part] ?? (part === 'NC' ? 'No colour' : part === 'GNYE' ? 'Green-yellow' : part))
  if (core.code === NO_COLOUR_CODE) return name('NC')
  if (core.code === PROTECTIVE_EARTH_CODE) return name('GNYE')
  const parsed = parseConductorColourCode(core.code)
  if (!parsed) return core.code
  return [parsed.base, parsed.ring].filter(Boolean).map((part) => name(part!)).join(' / ')
}
