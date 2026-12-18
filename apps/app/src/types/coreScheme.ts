/**
 * Colour order a cable follows when it is not the default of its kind. Stored on the cable
 * (`CableSpec.coreScheme`) so it travels with every copy, fork and reader of the spec.
 * `hd308-blue` is the older blue-bearing variant of the same count (3 without PE: BU BN BK;
 * 4G: BN BK BU GNYE). `numbered` is black cores with printed numbers.
 */
export const CORE_SCHEMES = [
  'hd308-blue', 'din47100', 'svv', 'knx', 'loxone-tree', 't568a', 't568b', 'numbered',
] as const

export type CoreScheme = (typeof CORE_SCHEMES)[number]
