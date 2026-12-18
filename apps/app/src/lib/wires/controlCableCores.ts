/**
 * Cores of control cables. They have no fixed electrical role: a core is whatever it gets wired to,
 * identified by its number and, where the cable follows a known colour code, its colour.
 */
import type { CableSpec } from '@/types/schema'
import type { WireConductor } from '@/types/projectV2'
import { CONDUCTOR_COLOUR_HEX as HEX, hasOpenCores, isControlCableKind } from './conductorColours'

const striped = (base: string, ring: string) => `linear-gradient(135deg, ${base} 50%, ${ring} 50%)`

/** DIN 47100, the colour order of LiYY, cores 1 to 16. */
const DIN_47100 = [
  HEX.WH, HEX.BN, HEX.GN, HEX.YE, HEX.GY, HEX.PK, HEX.BU, HEX.RD, HEX.BK, HEX.VT,
  striped(HEX.GY!, HEX.PK!), striped(HEX.RD!, HEX.BU!), striped(HEX.WH!, HEX.GN!), striped(HEX.BN!, HEX.GN!),
  striped(HEX.WH!, HEX.YE!), striped(HEX.YE!, HEX.BN!),
]
/** Cables without a colour code we can rely on show their cores by number only. */
const NUMBERED_ONLY = '#9ca3af'

/** Kind only: LiYY, SVV and JYSTY. Use {@link hasOpenCores} where a colour scheme can also free the cores of an `other` cable. */
export function isControlCable(kind: CableSpec['kind'] | undefined): boolean {
  return isControlCableKind(kind)
}

export { hasOpenCores }

/** Legacy CSS `colour` seeded for older readers; the resolver never reads it. */
export function controlCableConductors(cable: CableSpec): WireConductor[] {
  const total = Math.max(0, Math.floor(cable.conductors || 0))
  const signal = total - (cable.hasPE ? 1 : 0)
  return Array.from({ length: total }, (_, index): WireConductor => index >= signal
    ? { function: 'PE' }
    : { function: 'ctrl', marking: String(index + 1), colour: (cable.kind === 'LiYY' && DIN_47100[index]) || NUMBERED_ONLY })
}
