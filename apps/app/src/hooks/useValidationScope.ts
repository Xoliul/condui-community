import { useTranslation } from 'react-i18next'
import { useInstallationCountry } from '@/hooks/useInstallationCountry'
import { getValidationJurisdiction, hasValidationRules } from '@/lib/validation/core/jurisdiction'
import { useProjectStore } from '@/stores/projectStore'

/** How the validation panel presents itself for the project's installation country. */
export function useValidationScope(): { title: string; unavailable: boolean; basicOnly: boolean } {
  const { t } = useTranslation()
  const hasProject = useProjectStore((state) => state.currentProject != null)
  const country = useInstallationCountry()
  const basicOnly = hasProject && getValidationJurisdiction(country) === 'DE'
  return {
    // The panel names AREI only where AREI rules actually run.
    title: basicOnly ? t('validation.titleGermany') : t('validation.title', { defaultValue: 'Validation Results' }),
    unavailable: hasProject && !hasValidationRules(country),
    basicOnly,
  }
}
