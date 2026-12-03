import { getValidationJurisdiction } from '@/lib/validation/core/jurisdiction'
import type { Installation } from '@/types/schema'

/** What a new installation starts with in a country, beyond the shared defaults. */
export function countryInstallationDefaults(
  country: string | null | undefined,
): Partial<Pick<Installation, 'defaultCableKind' | 'mainSupply'>> {
  if (getValidationJurisdiction(country) !== 'DE') return {}
  return {
    defaultCableKind: 'NYM-J',
    mainSupply: { cable: { kind: 'NYM-J', conductors: 3, sectionMm2: 6, hasPE: true }, origin: 'grid' },
  }
}
