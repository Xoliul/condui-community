import { Trash2, Unlink } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import CustomDropdown from '@/components/common/CustomDropdown'
import { removeClampCoil, setClampTarget } from '@/handlers/eendraad/setClampTarget'
import { useEendraadWireSegments } from '@/hooks/eendraad'
import { useClampPhaseSystem } from '@/hooks/eendraad/useClampPhaseSystem'
import { findClampMeterProps, getClampTargets } from '@/lib/eendraad/clampMeterTargets'
import { clampConductorOptions, findClampTargetWire } from '@/lib/eendraad/clampTarget'
import { useProjectStore } from '@/stores/projectStore'
import type { ClampConductor } from '@/types/energyMeter'
import { labelClass, selectClass } from '../shared/propertiesSharedUtils'

const buttonClass =
  'flex w-full items-center justify-center gap-2 rounded-md border border-gray-300 px-2 py-1.5 text-sm text-gray-700 hover:border-sky-300 dark:border-gray-600 dark:text-gray-300'

/** What a picked clamp coil has of its own: the conductor it measures, and taking it off or away. */
export function ClampCoilProperties({ meterId, coil }: { meterId: string; coil: number }) {
  const { t } = useTranslation()
  const props = useProjectStore((state) => (state.currentProject ? findClampMeterProps(state.currentProject, meterId) : undefined))
  const target = (props ? getClampTargets(props)[coil] : null) ?? null
  const wires = useEendraadWireSegments(target !== null)
  const system = useClampPhaseSystem()
  const conductors = target ? clampConductorOptions(findClampTargetWire(target, wires), system) : []
  if (!props) return null

  return (
    <div className="space-y-3">
      {target && conductors.length > 0 && (
        <div>
          <span className={labelClass}>{t('endpoints.energyMeter.clampConductor')}</span>
          <CustomDropdown
            value={target.conductor ?? ''}
            onChange={(next) => {
              const conductor = next as ClampConductor | ''
              setClampTarget(
                meterId,
                { anchors: target.anchors, at: target.at, ...(conductor ? { conductor } : {}) },
                t('endpoints.energyMeter.clampConductor'),
                coil
              )
            }}
            options={[{ value: '', label: '—' }, ...conductors.map((option) => ({ value: option, label: option === 'DC-' ? 'DC−' : option }))]}
            className={selectClass}
          />
        </div>
      )}
      {target && (
        <button type="button" className={buttonClass} onClick={() => setClampTarget(meterId, null, t('endpoints.energyMeter.clampDetach'), coil)}>
          <Unlink className="h-4 w-4" aria-hidden />
          {t('endpoints.energyMeter.clampDetach')}
        </button>
      )}
      <button type="button" className={buttonClass} onClick={() => removeClampCoil(meterId, coil, t('endpoints.energyMeter.clampRemove'))}>
        <Trash2 className="h-4 w-4" aria-hidden />
        {t('endpoints.energyMeter.clampRemove')}
      </button>
    </div>
  )
}
