import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import {
  getCircuitTrunkDeviceMounting,
  getEndpointMounting,
  type ModuleMounting,
} from '@/lib/plan/panelPlanPlacementVisibility'
import { useProjectStore, type ProjectState } from '@/stores/projectStore'
import { editProperties } from '@/handlers/properties/editProperties'
import { labelClass } from '../shared/propertiesSharedUtils'

/**
 * Board or field for a module that can sit either in a distribution board or in the
 * building (domotica modules, relays, meters, converters). One choice moves it between the
 * panel view and the plan, and cable routing follows.
 */
export function EndpointMountingField({ endpointId }: { endpointId: string }) {
  const project = useProjectStore((state: ProjectState) => state.currentProject)
  const mounting = useMemo(
    () => (project ? getEndpointMounting(project, endpointId) : undefined),
    [project, endpointId]
  )
  return <MountingChoice mounting={mounting} />
}

/** The same choice for a device between the breaker and the loads of a circuit. */
export function TrunkDeviceMountingField({ deviceId }: { deviceId: string }) {
  const project = useProjectStore((state: ProjectState) => state.currentProject)
  const mounting = useMemo(
    () => (project ? getCircuitTrunkDeviceMounting(project, deviceId) : undefined),
    [project, deviceId]
  )
  return <MountingChoice mounting={mounting} />
}

function MountingChoice({ mounting }: { mounting: ModuleMounting | undefined }) {
  const { t } = useTranslation()
  if (!mounting) return null

  const options = [
    { value: 'panel' as const, label: t('endpoints.mounting.panel', 'Board'), title: mounting.panelName },
    { value: 'field' as const, label: t('endpoints.mounting.field', 'Field') },
    ...(mounting.enclosureId ? [{
      value: 'auxiliary' as const,
      label: mounting.enclosureName || t('panelCanvas.moduleEnclosure', 'Enclosure'),
      title: mounting.enclosureName,
    }] : []),
  ]

  return (
    <div className="pt-2 border-t border-gray-200 dark:border-gray-700">
      <label className={labelClass}>{t('endpoints.mounting.label', 'Location')}</label>
      <div className={`grid ${options.length === 3 ? 'grid-cols-3' : 'grid-cols-2'} gap-1 rounded-md bg-gray-100 p-1 dark:bg-gray-800`} role="radiogroup">
        {options.map((option) => {
          const active = (mounting.location === 'panel' && mounting.enclosureId
            ? 'auxiliary' : mounting.location) === option.value
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={active}
              title={option.title}
              onClick={() => {
                if (active || option.value === 'auxiliary') return
                editProperties({
                  actions: [{
                    kind: 'panelModuleVisibility',
                    panelId: mounting.panelId,
                    moduleRefKey: mounting.moduleRefKey,
                    visible: option.value === 'panel',
                  }],
                })
              }}
              className={`truncate rounded px-2 py-1 text-sm ${
                active
                  ? 'bg-white font-medium text-gray-900 shadow-sm dark:bg-gray-700 dark:text-white'
                  : 'text-gray-600 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white'
              }`}
            >
              {option.value === 'panel' && active ? mounting.panelName : option.label}
            </button>
          )
        })}
      </div>
    </div>
  )
}
