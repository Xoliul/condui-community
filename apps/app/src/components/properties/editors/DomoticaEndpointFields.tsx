import type { DomoticaControlKey, DomoticaOutputWireProps, Endpoint } from '@/types/schema'
import { DOMOTICA_CONTROL_OVERLAY_PATHS } from '@/lib/symbols'
import { useProjectStore } from '@/stores/projectStore'
import { editProperties } from '@/handlers/properties/editProperties'
import { isDrawnHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'
import { DOMOTICA_MAX_OUTPUTS } from '@/lib/eendraad/projectElectricalDomain'
import { labelClass, selectClass } from '../shared/propertiesSharedUtils'
import { DomoticaLabelTextField } from './DomoticaLabelTextField'
import { DomoticaLayoutField } from './DomoticaLayoutField'
import { DomoticaMainDeviceFields } from './DomoticaMainDeviceFields'
import { DOMOTICA_CONTROL_KEYS } from './endpointControlsUtils'

// Domotica-specific properties (symbol === 'domotica')
export function DomoticaEndpointFields({
  endpointId,
  endpoint,
  onUpdate,
  t,
}: {
  endpointId: string
  endpoint: Endpoint
  onUpdate: (id: string, updates: Partial<Endpoint>) => void
  t: (key: string, defaultValue?: string) => string
}) {
  const getEndpointById = useProjectStore((state) => state.getEndpointById)
  const findCircuitForEndpoint = useProjectStore((state) => state.findCircuitForEndpoint)
  const dom = endpoint.domoticaProps || {}
  const endpointCount = Math.max(1, Math.min(DOMOTICA_MAX_OUTPUTS, Math.trunc(dom.endpointCount ?? 1)))
  // A module on an output of a horizontal module stores no layout but is drawn horizontal too.
  const horizontal = useProjectStore((state) =>
    isDrawnHorizontalDomotica(endpoint, state.findCircuitForEndpoint(endpointId)?.circuit.endpoints ?? [endpoint])
  )
  const controlSet = new Set<DomoticaControlKey>(dom.control ?? [])

  const syncChildCounts = (next: {
    endpointCount?: number
    endpointChildEndpointIds?: string[]
    control?: DomoticaControlKey[]
  }) => {
    const info = findCircuitForEndpoint(endpointId)
    if (!info) return

    const nextEndpointCount = Math.max(
      1,
      Math.min(20, Math.trunc(next.endpointCount ?? endpointCount))
    )

    const existingEndpointChildIds = (
      next.endpointChildEndpointIds ??
      dom.endpointChildEndpointIds ??
      []
    ).filter((id) => !!getEndpointById(id))

    // Keep only existing children; do not auto-create endpoints when increasing count.
    // Output wires stay empty until the user drops something onto them.
    const endpointChildIds = [...existingEndpointChildIds]

    const removed = endpointChildIds.length > nextEndpointCount
      ? endpointChildIds.splice(nextEndpointCount)
      : []

    // Ensure per-output wire arrays exist and match the new counts so domotica
    // outputs get independent wire properties rather than reusing the trunk.
    const baseCable = info.circuit.cable
    const baseRoute = info.circuit.wireRoute ?? (info.circuit.inWall ? 'wall' : undefined)
    const baseInWall = info.circuit.inWall ?? false
    const baseHide = info.circuit.hideWireLabel

    const ensureWireArray = (
      arr: DomoticaOutputWireProps[] | undefined,
      desiredCount: number
    ): DomoticaOutputWireProps[] => {
      const nextArr = [...(arr ?? [])]
      while (nextArr.length < desiredCount) {
        nextArr.push({
          cable: { ...baseCable },
          inTube: info.circuit.inTube,
          wireRoute: baseRoute,
          inWall: baseInWall,
          hideWireLabel: baseHide,
        })
      }
      return nextArr.slice(0, desiredCount)
    }

    const nextEndpointOutputWires = ensureWireArray(dom.endpointOutputWires, nextEndpointCount)

    editProperties({
      edits: [{
        kind: 'endpoint',
        ids: [endpointId],
        set: {
          domoticaProps: {
            ...dom,
            ...next,
            endpointCount: nextEndpointCount,
            endpointChildEndpointIds: endpointChildIds,
            endpointOutputWires: nextEndpointOutputWires,
          },
        },
      }],
      actions: removed.length > 0 ? [{ kind: 'deleteEndpoints', endpointIds: removed }] : undefined,
    })
  }

  const toggleControl = (key: DomoticaControlKey) => {
    const next = new Set(controlSet)
    if (next.has(key)) {
      next.delete(key)
    } else {
      next.add(key)
    }
    syncChildCounts({ control: Array.from(next) })
  }

  return (
    <>
      <DomoticaLayoutField endpointId={endpointId} endpoint={endpoint} t={t} />
      {horizontal && <DomoticaLabelTextField endpointId={endpointId} endpoint={endpoint} t={t} />}
      {!horizontal && (
      <>
      {/* Control capabilities (top band of domotica frame) */}
      <div>
        <label className={labelClass}>{t('endpoints.domotica.controlArea', 'Control')}</label>
        <div className="mt-1 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {(
            DOMOTICA_CONTROL_KEYS.filter((key) =>
              [
                'programmed_control',
                'wireless_control',
                'detection_control',
                'button_control',
              ].includes(key)
            ) as Array<keyof typeof DOMOTICA_CONTROL_OVERLAY_PATHS>
          ).map((key) => {
            const active = controlSet.has(key)
            const labelKey =
              key === 'programmed_control'
                ? 'control_programmed'
                : key === 'wireless_control'
                  ? 'control_wireless'
                  : key === 'detection_control'
                    ? 'control_detection'
                    : 'control_button'
            const iconPath = DOMOTICA_CONTROL_OVERLAY_PATHS[key]
            return (
              <button
                key={key}
                type="button"
                onClick={() => toggleControl(key)}
                className={`flex flex-col items-center justify-center px-2 py-2 rounded-md border-2 text-xs font-medium transition-colors ${
                  active
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300'
                    : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-sky-300'
                }`}
              >
                <div className="h-10 flex items-center justify-center">
                  <img src={iconPath} alt="" className="w-10 h-10 dark:invert" />
                </div>
                <div className="mt-0.5 text-[10px] leading-tight text-center">
                  {t(`endpoints.domotica.${labelKey}`, labelKey)}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      <DomoticaMainDeviceFields
        domoticaProps={dom}
        onChange={(domoticaProps) => onUpdate(endpointId, { domoticaProps })}
        t={t}
      />
      </>
      )}

      <div>
        <label className={labelClass}>
          {t('endpoints.domotica.endpointCount', 'Number of inputs/outputs')}
        </label>
        <input
          type="number"
          min={1} max={DOMOTICA_MAX_OUTPUTS}
          value={endpointCount}
          onChange={(e) => syncChildCounts({ endpointCount: Number(e.target.value || 1) })}
          className={selectClass}
        />
      </div>
    </>
  )
}
