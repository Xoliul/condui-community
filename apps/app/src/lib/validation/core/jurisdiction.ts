import { normalizeAddressCountry } from '@/lib/properties/addressCountry'

/** Resolve the ruleset jurisdiction, defaulting projects without a country to Belgium. */
export function getValidationJurisdiction(country: string | null | undefined): string {
  return (country && normalizeAddressCountry(country)) || 'BE'
}

/** Countries with at least a basic rule pack (see `../rules`). */
export function hasValidationRules(country: string | null | undefined): boolean {
  return ['BE', 'DE'].includes(getValidationJurisdiction(country))
}
