import type { CableSpec } from '@/types/schema'

export type WireConductorOption = {
  value: string
  label: string
  conductors: number
  hasPE: boolean
}

/** AC conductor dropdown values (2 / 3 / 4 without PE are distinct from 2G / 3G / 4G). */
export const AC_WIRE_CONDUCTOR_OPTIONS: WireConductorOption[] = [
  { value: '2', label: '2', conductors: 2, hasPE: false },
  { value: '2G', label: '2G', conductors: 2, hasPE: true },
  { value: '3', label: '3', conductors: 3, hasPE: false },
  { value: '3G', label: '3G', conductors: 3, hasPE: true },
  { value: '4', label: '4', conductors: 4, hasPE: false },
  { value: '4G', label: '4G', conductors: 4, hasPE: true },
  { value: '5G', label: '5G', conductors: 5, hasPE: true },
  { value: '6G', label: '6G', conductors: 6, hasPE: true },
  { value: '7G', label: '7G', conductors: 7, hasPE: true },
]

export const DC_WIRE_CONDUCTOR_OPTIONS: WireConductorOption[] = [
  { value: '2', label: '2', conductors: 2, hasPE: false },
  { value: '4', label: '4', conductors: 4, hasPE: false },
  { value: '6', label: '6', conductors: 6, hasPE: false },
  { value: '8', label: '8', conductors: 8, hasPE: false },
  { value: '10', label: '10', conductors: 10, hasPE: false },
  { value: '12', label: '12', conductors: 12, hasPE: false },
  { value: '14', label: '14', conductors: 14, hasPE: false },
  { value: '16', label: '16', conductors: 16, hasPE: false },
  { value: '2G', label: '2G', conductors: 2, hasPE: true },
  { value: '3G', label: '3G', conductors: 3, hasPE: true },
  { value: '4G', label: '4G', conductors: 4, hasPE: true },
  { value: '5G', label: '5G', conductors: 5, hasPE: true },
  { value: '6G', label: '6G', conductors: 6, hasPE: true },
  { value: '7G', label: '7G', conductors: 7, hasPE: true },
]

export function getWireConductorOptions(isDC: boolean): WireConductorOption[] {
  return isDC ? DC_WIRE_CONDUCTOR_OPTIONS : AC_WIRE_CONDUCTOR_OPTIONS
}

export function resolveConductorDropdownValue(cable: CableSpec, isDC: boolean): string {
  const conductorOptions = getWireConductorOptions(isDC)
  const conductors = isDC ? cable.conductors || 2 : cable.conductors
  const hasPE = cable.hasPE ?? false
  const display = hasPE ? `${conductors}G` : `${conductors}`
  return (
    conductorOptions.find((opt) => opt.value === display)?.value ??
    conductorOptions.find((opt) => opt.conductors === conductors && opt.hasPE === hasPE)?.value ??
    display
  )
}

/** Every AC and DC choice once, fewest cores first, for wires that may be either. */
export function getExtendedWireConductorOptions(): WireConductorOption[] {
  const all = new Map([...DC_WIRE_CONDUCTOR_OPTIONS, ...AC_WIRE_CONDUCTOR_OPTIONS].map((option) => [option.value, option]))
  return [...all.values()].sort((a, b) => a.conductors - b.conductors || Number(a.hasPE) - Number(b.hasPE))
}

const FREE_CORE_COUNTS = [1, 2, 3, 4, 5, 6, 7, 8, 10, 12, 14, 16, 20, 25]

/**
 * Choices for a cable that comes in any core count (control cables and `other`). The count is the
 * only way to give a cable more cores, so it must reach every size such a cable is sold in.
 */
export function getFreeWireConductorOptions(): WireConductorOption[] {
  return FREE_CORE_COUNTS.flatMap((conductors) => [
    { value: `${conductors}`, label: `${conductors}`, conductors, hasPE: false },
    ...(conductors > 1 ? [{ value: `${conductors}G`, label: `${conductors}G`, conductors, hasPE: true }] : []),
  ])
}

/** The options with the cable's own count in its place when the list lacks it. */
export function withCurrentConductorOption(options: WireConductorOption[], cable: CableSpec): WireConductorOption[] {
  const hasPE = cable.hasPE ?? false
  const conductors = cable.conductors
  if (!conductors || options.some((option) => option.conductors === conductors && option.hasPE === hasPE)) return options
  const value = `${conductors}${hasPE ? 'G' : ''}`
  return [...options, { value, label: value, conductors, hasPE }]
    .sort((a, b) => a.conductors - b.conductors || Number(a.hasPE) - Number(b.hasPE))
}
