/**
 * Identifiers of plan-only telecom outlets (UTP/RJ45 data outlet, coax TV outlet). Kept in a
 * dependency-free module so the schema-version logic can use it without import cycles.
 */
export const TELECOM_OUTLET_ELEMENT_KIND = 'telecom.outlet' as const
export const TELECOM_SYSTEM_ID = 'system_data_network' as const
export const TELECOM_LAYER_ID = 'layer_telecom' as const
export const TELECOM_ELEMENT_ID_PREFIX = 'elem_telecom_' as const
export const TELECOM_OUTLET_MAX_COUNT = 10

export const TELECOM_OUTLET_SYMBOL_IDS = ['data_outlet_utp', 'data_outlet_coax', 'data_outlet_generic'] as const
export type TelecomOutletSymbolId = (typeof TELECOM_OUTLET_SYMBOL_IDS)[number]
export const TELECOM_OUTLET_MEDIA = ['generic', 'utp', 'coax', 'custom'] as const
export type TelecomOutletMedium = (typeof TELECOM_OUTLET_MEDIA)[number]
/** Longest own text in the box of a `custom` outlet. */
export const TELECOM_OUTLET_CUSTOM_TEXT_MAX_LENGTH = 8

export function isTelecomOutletSymbolId(symbolId: string): symbolId is TelecomOutletSymbolId {
  return (TELECOM_OUTLET_SYMBOL_IDS as readonly string[]).includes(symbolId)
}

export function isTelecomOutletMedium(value: unknown): value is TelecomOutletMedium {
  return typeof value === 'string' && (TELECOM_OUTLET_MEDIA as readonly string[]).includes(value)
}

/** The medium implied by a library symbol (also the fallback for a stored unknown medium). */
export function telecomMediumForSymbolId(symbolId: TelecomOutletSymbolId): TelecomOutletMedium {
  if (symbolId === 'data_outlet_coax') return 'coax'
  if (symbolId === 'data_outlet_generic') return 'generic'
  return 'utp'
}

/** Generic and custom outlets share the empty-box library symbol. */
export function telecomSymbolIdForMedium(medium: TelecomOutletMedium): TelecomOutletSymbolId {
  if (medium === 'coax') return 'data_outlet_coax'
  if (medium === 'utp') return 'data_outlet_utp'
  return 'data_outlet_generic'
}
