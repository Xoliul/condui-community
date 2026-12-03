import { useTranslation } from 'react-i18next'
import { useProjectStore, type ProjectState } from '@/stores/projectStore'
import type { Endpoint } from '@/types/schema'
import { getProtectionTypeDropdownOptions, ProtectionDeviceElectricalFields } from '../ProtectionDeviceElectricalFields'
import { labelClass, selectClass, visibilityToggleClass } from '../shared/propertiesSharedUtils'
import {
  getDomoticaOutputProtectionDefaults,
  getDomoticaOutputProtectionLabelSource,
} from '@/lib/eendraad/domoticaOutputProtection'
import { isProtectionLabelPartVisible, toggleProtectionLabelVisibility } from '@/lib/protectionLabels'

const FIELDS = ['ratingA', 'curve', 'breakingCapacityKa', 'breakingCapacityOption', 'polesConfig', 'poles'] as const

/** A cleared value is sent as null: a nested patch only removes a stored field that way. */
const toPatch = (values: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value === undefined ? null : value]))

/** Rating, curve and type of a fuse or breaker on a domotica output: the shared protection fields. */
export function DomoticaOutputProtectionFields({
  endpointId,
  endpoint,
  onUpdate,
}: {
  endpointId: string
  endpoint: Endpoint
  onUpdate: (id: string, updates: Partial<Endpoint>) => void
}) {
  const { t } = useTranslation()
  const project = useProjectStore((state: ProjectState) => state.currentProject)
  const source = getDomoticaOutputProtectionLabelSource(endpoint)
  const type = source.protectionType === 'FUSE' ? 'FUSE' : 'MCB'
  const typeOptions = getProtectionTypeDropdownOptions(t as never, 'supplyTrunk').filter(
    (option) => option.value === 'MCB' || option.value === 'FUSE'
  )
  const update = (updates: Record<string, unknown>) => onUpdate(endpointId, updates as Partial<Endpoint>)
  return (
    <ProtectionDeviceElectricalFields
      t={t}
      selectClass={selectClass}
      labelClass={labelClass}
      visibilityToggleClass={visibilityToggleClass}
      protectionType={type}
      ratingA={source.ratingA}
      curve={source.curve}
      breakingCapacityKa={source.breakingCapacityKa}
      breakingCapacityOption={source.breakingCapacityOption}
      polesConfig={source.polesConfig}
      poles={source.poles}
      typeDropdownOptions={typeOptions}
      onProtectionTypeChange={(next) =>
        update({
          symbol: next === 'FUSE' ? 'fuse' : 'mcb',
          protectionProps: toPatch(getDomoticaOutputProtectionDefaults(next === 'FUSE' ? 'fuse' : 'mcb', project)),
        })
      }
      onPatch={(patch) =>
        update({
          protectionProps: toPatch(
            Object.fromEntries(FIELDS.filter((key) => key in patch).map((key) => [key, patch[key]]))
          ),
        })
      }
      isProtectionLabelVisible={(key) => isProtectionLabelPartVisible(source, key)}
      toggleProtectionLabel={(key) => update({ symbolLabelDisplay: toggleProtectionLabelVisibility(source, key) })}
    />
  )
}
