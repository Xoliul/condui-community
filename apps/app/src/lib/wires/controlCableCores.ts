/**
 * Cores of control cables. They have no fixed electrical role: a core is whatever it gets wired to,
 * identified by its number and, where the cable follows a known colour code, its colour.
 */
import type { CableSpec } from '@/types/schema'
import type { WireConductor } from '@/types/projectV2'

const CONTROL_CABLE_KINDS: ReadonlySet<string> = new Set(['LiYY', 'SVV', 'JYSTY'])

const WHITE = '#f5f5f4', BROWN = '#8b5a2b', GREEN = '#3f9b4a', YELLOW = '#e3c62b', GREY = '#8b95a5',
  PINK = '#f0a0c0', BLUE = '#3b6fd8', RED = '#d23b3b', BLACK = '#1f1f1f', VIOLET = '#7c3aed'
const striped = (base: string, ring: string) => `linear-gradient(135deg, ${base} 50%, ${ring} 50%)`

/** DIN 47100, the colour order of LiYY, cores 1 to 16. */
const DIN_47100 = [
  WHITE, BROWN, GREEN, YELLOW, GREY, PINK, BLUE, RED, BLACK, VIOLET,
  striped(GREY, PINK), striped(RED, BLUE), striped(WHITE, GREEN), striped(BROWN, GREEN),
  striped(WHITE, YELLOW), striped(YELLOW, BROWN),
]
/** Cables without a colour code we can rely on show their cores by number only. */
const NUMBERED_ONLY = '#9ca3af'

export function isControlCable(kind: CableSpec['kind'] | undefined): boolean {
  return !!kind && CONTROL_CABLE_KINDS.has(kind)
}

export function controlCableConductors(cable: CableSpec): WireConductor[] {
  const total = Math.max(0, Math.floor(cable.conductors || 0))
  const signal = total - (cable.hasPE ? 1 : 0)
  return Array.from({ length: total }, (_, index): WireConductor => index >= signal
    ? { function: 'PE' }
    : { function: 'ctrl', marking: String(index + 1), colour: (cable.kind === 'LiYY' && DIN_47100[index]) || NUMBERED_ONLY })
}
