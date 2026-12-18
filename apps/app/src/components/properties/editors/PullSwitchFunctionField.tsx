import { useTranslation } from 'react-i18next'
import type { Endpoint } from '@/types/schema'
import { getSwitchSymbolPaths } from '@/lib/symbols'

const labelClass = 'block text-xs font-medium text-gray-700 dark:text-gray-300'

export function PullSwitchFunctionField({
  endpoint,
  endpointId,
  onUpdate,
}: {
  endpoint: Endpoint
  endpointId: string
  onUpdate: (id: string, patch: Partial<Endpoint>) => void
}) {
  const { t } = useTranslation()
  const value = endpoint.switchProps?.pullTwoWay === true
  const options = [
    { value: false, label: t('endpoints.pullSwitchSinglePole', 'Single-pole'), icon: getSwitchSymbolPaths('switch_1p_pull').basePath },
    { value: true, label: t('endpoints.pullSwitchTwoWay', 'Two-way'), icon: getSwitchSymbolPaths('switch_1p_pull', { pullTwoWay: true }).basePath },
  ]
  return (
    <div>
      <label className={labelClass}>{t('endpoints.pullSwitchFunction', 'Switch function')}</label>
      <div className="mt-1 flex gap-2">
        {options.map((option) => (
          <button key={String(option.value)} type="button" onClick={() => option.value !== value && onUpdate(endpointId, { switchProps: { ...endpoint.switchProps, pullTwoWay: option.value } })} aria-pressed={option.value === value} className={`flex-1 px-3 py-1.5 text-xs font-medium rounded-md border flex flex-col items-center justify-center gap-0.5 ${option.value === value ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/30 text-sky-700 dark:text-sky-300' : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 bg-white dark:bg-gray-800 hover:border-sky-300'}`}>
            <img src={option.icon} alt="" className="w-8 h-8 mb-1 opacity-90 dark:invert" aria-hidden="true" />
            <span className="leading-tight">{option.label}</span>
          </button>
        ))}
      </div>
    </div>
  )
}
