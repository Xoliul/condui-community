import { useTranslation } from 'react-i18next'
import CustomDropdown from '@/components/common/CustomDropdown'
import { DebouncedTextInput } from '@/components/forms'
import { POLE_CONFIG_OPTIONS, configFromPoles, polesConfigToDisplay, polesFromConfig } from '@/constants/poleConfig'
import { getClampMeterAvailability, type MeterConnection } from '@/lib/eendraad/clampMeter'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { useProjectStore } from '@/stores/projectStore'
import { ClampLinkFields } from './ClampLinkFields'
import { setClampCoils } from '@/handlers/eendraad/setClampTarget'
import { MAX_CLAMP_COILS } from '@/lib/eendraad/clampMeterTargets'
import type { EnergyMeterDeviceProps, PolesConfig } from '@/types/schema'
import { labelClass, selectClass } from '../shared/propertiesSharedUtils'

const iconProps = {
  viewBox: '0 0 48 48', fill: 'none', stroke: 'currentColor', strokeWidth: 2,
  strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, className: 'h-10 w-10',
} as const

/** The cable runs through the meter. */
const DirectMeterIcon = () => (
  <svg {...iconProps}>
    <path d="M24 2V12M24 36V46" />
    <rect x="13" y="12" width="22" height="24" />
    <path d="M13 18H35" />
  </svg>
)

/** The meter sits beside the cable and reads it through a coil around it. */
const ClampMeterIcon = () => (
  <svg {...iconProps}>
    <path d="M36 2V46" />
    <ellipse cx="36" cy="24" rx="10" ry="4.5" />
    <rect x="4" y="12" width="16" height="24" />
    <path d="M4 18H20M20 24H26" />
  </svg>
)

export function EnergyMeterFields({
  meterId,
  value,
  onChange,
}: {
  meterId: string
  value: EnergyMeterDeviceProps
  onChange: (patch: Partial<EnergyMeterDeviceProps>) => void
}) {
  const { t } = useTranslation()
  const availability = useProjectStore((state) =>
    state.currentProject
      ? getClampMeterAvailability(getProjectElectricalPanels(state.currentProject), meterId)
      : 'unsupported'
  )
  const connection: MeterConnection = value.connection ?? 'direct'
  const clampBlocked = connection === 'direct' && availability === 'downstream'

  return (
    <>
      {(availability !== 'unsupported' || connection === 'clamp') && (
        <div>
          <span className={labelClass}>{t('endpoints.energyMeter.connection')}</span>
          <div className="grid grid-cols-2 gap-2">
            {(['direct', 'clamp'] as const).map((option) => {
              const isActive = connection === option
              return (
                <button
                  key={option}
                  type="button"
                  disabled={option === 'clamp' && clampBlocked}
                  onClick={() => {
                    if (!isActive) onChange({ connection: option })
                  }}
                  className={`flex flex-col items-center justify-center gap-1 rounded-md border-2 px-2 py-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${
                    isActive
                      ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-900/20 dark:text-sky-300'
                      : 'border-gray-300 bg-white text-gray-700 enabled:hover:border-sky-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                  }`}
                  aria-pressed={isActive}
                >
                  {option === 'direct' ? <DirectMeterIcon /> : <ClampMeterIcon />}
                  <span className="text-center text-[11px] leading-tight">
                    {t(`endpoints.energyMeter.connection_${option}`)}
                  </span>
                </button>
              )
            })}
          </div>
          {clampBlocked && (
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{t('endpoints.energyMeter.clampEndOnly')}</p>
          )}
        </div>
      )}
      {connection === 'clamp' && <ClampLinkFields meterId={meterId} value={value} onChange={onChange} />}
      {connection === 'clamp' ? (
        <div>
          <label className={labelClass}>{t('endpoints.energyMeter.clampCoils')}</label>
          <DebouncedTextInput
            type="number"
            min={1}
            max={MAX_CLAMP_COILS}
            className={selectClass}
            value={String(value.clampCoils ?? 1)}
            resetKey={meterId}
            onCommit={(text) => {
              const parsed = Math.min(MAX_CLAMP_COILS, Math.max(1, Math.floor(Number(text)) || 1))
              if (parsed !== (value.clampCoils ?? 1)) setClampCoils(meterId, parsed, t('endpoints.energyMeter.clampCoils'))
            }}
          />
        </div>
      ) : (
        <div>
          <label className={labelClass}>{t('protections.polesConfig', 'Pole configuration')}</label>
          <CustomDropdown
            value={polesConfigToDisplay(value.polesConfig) || configFromPoles(value.poles) || ''}
            onChange={(nextValue) => {
              const config = nextValue as PolesConfig | ''
              onChange({ polesConfig: config || undefined, poles: config ? polesFromConfig(config) : undefined })
            }}
            options={[{ value: '', label: '-' }, ...POLE_CONFIG_OPTIONS.map((option) => ({ value: option, label: option }))]}
            className={selectClass}
          />
        </div>
      )}
    </>
  )
}
