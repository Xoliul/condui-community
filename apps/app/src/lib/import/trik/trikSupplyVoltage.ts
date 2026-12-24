import { defaultVoltagesForSystem, normalizeNominalVoltageSystem, type NominalVoltageSystem } from '@/constants/nominalVoltage'
import type { EarthingSystemType, Installation } from '@/types/schema'

type NominalVoltage = Installation['nominalVoltage']

const forSystem = (system: NominalVoltageSystem): NominalVoltage => ({ system, ...defaultVoltagesForSystem(system) })

/**
 * The supply TRiK states on its document, such as `3 x 400V + N ~ 50Hz` or `3 x 230V ~ 50Hz`.
 * Undefined for a missing value or a net Condui has no supply system for.
 */
export function parseTrikStroomtype(value: string | null | undefined): NominalVoltage | undefined {
  const match = value?.match(/^\s*([1-3])\s*x\s*(\d+)\s*V?\s*(\+\s*N\b)?/i)
  if (!match) return undefined
  const net = `${match[1]}x${match[2]}${match[3] ? '+N' : ''}`
  switch (net) {
    case '3x400+N':
      return forSystem('3N~')
    case '3x230':
      return forSystem('3~')
    case '2x230':
    case '1x230':
      return forSystem('2~')
    case '1x400+N':
    case '1x230+N':
      return forSystem('1N~')
    default:
      return undefined
  }
}

/**
 * The `Stroomtype` of a supply system, one of the four TRiK offers. Undefined where it has no counterpart.
 */
export function formatTrikStroomtype(system: string | undefined): string | undefined {
  switch (system && normalizeNominalVoltageSystem(system)) {
    case '3N~':
      return '3 x 400V + N ~ 50Hz'
    case '3~':
      return '3 x 230V ~ 50Hz'
    case '2~':
      return '2 x 230V ~ 50Hz'
    case '1N~':
      return '1 x 400V + N ~ 50Hz'
    default:
      return undefined
  }
}

const TRIK_EARTHING_SYSTEMS: readonly string[] = ['TT', 'TN-S', 'TN-C', 'TN-C-S', 'IT'] satisfies EarthingSystemType[]

/**
 * TRiK's `NetSystem`; Condui stores the same spellings. TRiK's default is a plain `TN`, which it leaves
 * out of the file. Condui has no unspecified TN, so that stays unset rather than guessing a variant.
 */
export function parseTrikNetSystem(value: string | null | undefined): EarthingSystemType | undefined {
  const system = value?.trim().toUpperCase()
  return system && TRIK_EARTHING_SYSTEMS.includes(system) ? (system as EarthingSystemType) : undefined
}

/**
 * For files without a `Stroomtype`. TRiK leaves out its default, 2×230 V, also when nobody chose it, so
 * the supply wires decide; a two-wire supply is ambiguous and read as 2×230 V.
 */
export function inferNominalVoltageFromSupplyConductors(conductors: number | undefined): NominalVoltage | undefined {
  if (conductors == null) return undefined
  if (conductors <= 2) return forSystem('2~')
  return forSystem(conductors === 3 ? '3~' : '3N~')
}
