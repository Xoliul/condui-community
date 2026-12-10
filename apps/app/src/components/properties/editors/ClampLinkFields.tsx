import { Eye, EyeOff, Unlink } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import CustomDropdown from '@/components/common/CustomDropdown'
import { setClampTarget } from '@/handlers/eendraad/setClampTarget'
import { DEFAULT_CLAMP_CABLE } from '@/lib/layout/clampLinks'
import { getClampTargets } from '@/lib/eendraad/clampMeterTargets'
import type { ClampCable } from '@/types/energyMeter'
import type { EnergyMeterDeviceProps } from '@/types/schema'
import { selectClass, visibilityToggleClass } from '../shared/propertiesSharedUtils'

const KINDS: ClampCable['kind'][] = ['SVV', 'LiYY', 'VTLB', 'JYSTY']
const SIZES = ['2×0.5', '2×0.75', '2×1.5', '4×0.5', '4×0.75']

/** The signal cable of a clamp meter, and taking all its coils off the measured cables. */
export function ClampLinkFields({
  meterId,
  value,
  onChange,
}: {
  meterId: string
  value: EnergyMeterDeviceProps
  onChange: (patch: Partial<EnergyMeterDeviceProps>) => void
}) {
  const { t } = useTranslation()
  const cable = value.clampCable ?? DEFAULT_CLAMP_CABLE
  const size = `${String(cable.conductors)}×${String(cable.sectionMm2)}`
  const shown = value.showClampCable ?? false
  const leadsDrawn = !value.hideLeads
  const attached = getClampTargets(value).filter(Boolean).length
  const canRelease = attached > 0

  return (
    <div>
      <button
        type="button"
        onClick={() => onChange({ hideLeads: leadsDrawn })}
        aria-pressed={leadsDrawn}
        className={`mb-3 flex w-full items-center justify-center gap-2 rounded-md border px-2 py-1.5 text-sm ${
          leadsDrawn
            ? 'border-sky-400 bg-sky-50 text-sky-800 dark:border-sky-500 dark:bg-sky-950 dark:text-sky-200'
            : 'border-gray-300 text-gray-700 hover:border-sky-300 dark:border-gray-600 dark:text-gray-300'
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden>
          <circle cx="4" cy="12" r="1.5" />
          <circle cx="20" cy="12" r="1.5" />
          <path d="M6 12h12" />
        </svg>
        {t('endpoints.energyMeter.clampLeads')}
      </button>
      {leadsDrawn && (
        <>
          <div className="mb-1 flex items-center gap-2">
            <span className="block text-sm font-medium text-gray-700 dark:text-gray-300">{t('endpoints.energyMeter.clampCable')}</span>
            <button
              type="button"
              onClick={() => onChange({ showClampCable: !shown })}
              className={visibilityToggleClass(shown)}
              title={t('endpoints.energyMeter.clampCableShow')}
              aria-pressed={shown}
            >
              {shown ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <CustomDropdown
              value={cable.kind}
              onChange={(kind) => onChange({ clampCable: { ...cable, kind: kind as ClampCable['kind'] } })}
              options={KINDS.map((kind) => ({ value: kind, label: kind }))}
              className={selectClass}
            />
            <CustomDropdown
              value={size}
              onChange={(next) => {
                const [conductors, sectionMm2] = String(next).split('×').map(Number)
                onChange({ clampCable: { ...cable, conductors: conductors!, sectionMm2: sectionMm2! } })
              }}
              options={[...new Set([size, ...SIZES])].map((option) => ({ value: option, label: `${option} mm²` }))}
              className={selectClass}
            />
          </div>
        </>
      )}
      {canRelease && (
        <button
          type="button"
          onClick={() => setClampTarget(meterId, null, t(attached > 1 || (value.clampCoils ?? 1) > 1 ? 'endpoints.energyMeter.clampDetachAll' : 'endpoints.energyMeter.clampDetach'))}
          className="mt-2 flex w-full items-center justify-center gap-2 rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-700 hover:border-sky-300 dark:border-gray-600 dark:text-gray-300"
        >
          <Unlink className="h-4 w-4" aria-hidden />
          {t((value.clampCoils ?? 1) > 1 ? 'endpoints.energyMeter.clampDetachAll' : 'endpoints.energyMeter.clampDetach')}
        </button>
      )}
    </div>
  )
}
