import { useTranslation } from 'react-i18next'
import { DebouncedTextInput } from '@/components/forms'
import {
  TELECOM_OUTLET_CUSTOM_TEXT_MAX_LENGTH,
  TELECOM_OUTLET_MAX_COUNT,
  TELECOM_OUTLET_MEDIA,
  type TelecomOutletMedium,
} from '@/lib/projectV2/telecomOutletConstants'
import { getTelecomOutlet, type TelecomOutlet } from '@/lib/projectV2/telecomOutlets'
import { editTelecomOutlets } from '@/handlers/plan/telecomOutletHandlers'
import type { ProjectV2 } from '@/types/projectV2'
import { labelClass, selectClass } from '../shared/propertiesSharedUtils'

const MEDIUM_ICON_PATHS: Record<TelecomOutletMedium, string> = {
  generic: '/symbols/telecom/data_outlet_generic_icon.svg',
  utp: '/symbols/telecom/data_outlet_utp_icon.svg',
  coax: '/symbols/telecom/data_outlet_coax_icon.svg',
  custom: '/symbols/telecom/data_outlet_custom_icon.svg',
}

export interface TelecomOutletPatch {
  medium?: TelecomOutletMedium
  customText?: string | null
  count?: number
  label?: string | null
}

/** Type (symbol buttons), own text, number of connections and label of a plan-only data outlet. */
export function TelecomOutletProperties({
  outlet,
  readOnly,
  onUpdate,
}: {
  outlet: TelecomOutlet
  readOnly?: boolean
  onUpdate: (patch: TelecomOutletPatch) => void
}) {
  const { t } = useTranslation()
  return (
    <div className="space-y-4">
      <div>
        <label className={labelClass}>{t('telecomOutlet.type')}</label>
        <div className="grid grid-cols-4 gap-2">
          {TELECOM_OUTLET_MEDIA.map((medium) => {
            const isActive = outlet.medium === medium
            return (
              <button
                key={medium}
                type="button"
                disabled={readOnly}
                onClick={() => {
                  if (!isActive) onUpdate({ medium })
                }}
                className={`flex flex-col items-center justify-center gap-1 rounded-md border-2 px-1 py-2 text-xs font-medium transition-colors disabled:cursor-default disabled:opacity-60 ${
                  isActive
                    ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-900/20 dark:text-sky-300'
                    : 'border-gray-300 bg-white text-gray-700 hover:border-sky-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
                }`}
                aria-pressed={isActive}
              >
                <img src={MEDIUM_ICON_PATHS[medium]} alt="" aria-hidden="true" className="h-10 w-10 dark:invert" />
                <span className="max-w-full truncate">{t(`telecomOutlet.${medium}`)}</span>
              </button>
            )
          })}
        </div>
      </div>
      {outlet.medium === 'custom' && (
        <div>
          <label className={labelClass}>{t('telecomOutlet.customText')}</label>
          <DebouncedTextInput
            type="text"
            maxLength={TELECOM_OUTLET_CUSTOM_TEXT_MAX_LENGTH}
            value={outlet.customText ?? ''}
            disabled={readOnly}
            onCommit={(value) => onUpdate({ customText: value.trim() === '' ? null : value })}
            className={selectClass}
          />
        </div>
      )}
      <div>
        <label className={labelClass}>{t('telecomOutlet.count')}</label>
        <DebouncedTextInput
          type="number"
          min={1}
          max={TELECOM_OUTLET_MAX_COUNT}
          value={String(outlet.count)}
          disabled={readOnly}
          onCommit={(value) => {
            const count = Math.round(Number.parseFloat(value.replace(',', '.')))
            if (Number.isFinite(count)) onUpdate({ count: Math.min(TELECOM_OUTLET_MAX_COUNT, Math.max(1, count)) })
          }}
          className={selectClass}
        />
      </div>
      <div>
        <label className={labelClass}>{t('telecomOutlet.label')}</label>
        <DebouncedTextInput
          type="text"
          maxLength={40}
          value={outlet.label ?? ''}
          disabled={readOnly}
          onCommit={(value) => onUpdate({ label: value.trim() === '' ? null : value })}
          className={selectClass}
        />
      </div>
    </div>
  )
}

/** The panel content for a selected outlet; renders nothing when it no longer exists. */
export function SelectedTelecomOutletProperties({
  project,
  outletId,
  readOnly,
}: {
  project: ProjectV2 | null
  outletId: string
  readOnly?: boolean
}) {
  const outlet = project ? getTelecomOutlet(project, outletId) : undefined
  if (!outlet) return null
  return (
    <TelecomOutletProperties
      key={outlet.id}
      outlet={outlet}
      readOnly={readOnly}
      onUpdate={(patch) => editTelecomOutlets([outlet.id], patch)}
    />
  )
}
