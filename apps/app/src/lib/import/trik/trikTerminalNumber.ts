/** The terminal a TRiK connection clamp (`Aansluitklem`) names in its `Tekst`. */
export type TrikTerminalNumber = { stripId: string; pin: number }

/** TRiK has no strip identity, so a bare number sits on strip X1. */
export const TRIK_DEFAULT_STRIP_ID = '1'

const STRIP_QUALIFIED = /^X?(\d+)[-.](\d+)$/i
const PLAIN_NUMBER = /^\d+$/

/**
 * Reads `7` (strip 1, terminal 7) or a strip-qualified `X2-3`, `X2.3`, `X2.03`, `2-3`, `2.3`.
 * Anything else (empty, text, zero) is no explicit number and keeps the automatic numbering.
 */
export function parseTrikTerminalNumber(text: string | null | undefined): TrikTerminalNumber | undefined {
  const value = text?.trim() ?? ''
  if (PLAIN_NUMBER.test(value)) {
    const pin = Number(value)
    return pin > 0 ? { stripId: TRIK_DEFAULT_STRIP_ID, pin } : undefined
  }
  const match = STRIP_QUALIFIED.exec(value)
  if (!match) return undefined
  const strip = Number(match[1])
  const pin = Number(match[2])
  return strip > 0 && pin > 0 ? { stripId: String(strip), pin } : undefined
}
