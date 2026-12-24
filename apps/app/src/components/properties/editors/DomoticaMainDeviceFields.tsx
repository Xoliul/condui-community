import type { Endpoint, SymbolKey } from '@/types/schema'
import { getSymbolById } from '@/lib/symbols'
import { DOMOTICA_MAIN_SYMBOLS, getDomoticaMainSymbolChoice } from '@/lib/eendraad/domoticaMainDevice'
import { labelClass } from '../shared/propertiesSharedUtils'
import { SocketSwitchGrid } from './SocketSwitchGrid'
import { SocketTypeGrid, SwitchPolesGrid, SwitchTypeDropdown, SymbolDropdown } from './EndpointControls'
import { SWITCH_TYPE_SYMBOLS, normalizeSocketSymbol, normalizeSwitchSymbol } from './endpointControlsUtils'

type DomoticaProps = NonNullable<Endpoint['domoticaProps']>

const DOMOTICA_MAIN_TYPES = ['none', 'socket', 'switch', 'symbol'] as const

/** The device drawn inside a vertical module's frame, with the options of the chosen kind. */
export function DomoticaMainDeviceFields({
  domoticaProps: dom,
  onChange,
  t,
}: {
  domoticaProps: DomoticaProps
  onChange: (domoticaProps: DomoticaProps) => void
  t: (key: string, defaultValue?: string) => string
}) {
  const mainDeviceType = dom.mainDeviceType ?? 'none'
  const mainSwitchSymbol = (dom.mainSwitchSymbol as SymbolKey | undefined) ?? 'switch'
  const mainSocketSymbol = (dom.mainSocketSymbol as SymbolKey | undefined) ?? 'socket_gnd_child'
  const mainSwitchProps = dom.mainSwitchProps ?? {}
  const mainSocketProps = dom.mainSocketProps ?? {}
  const mainSymbol = getDomoticaMainSymbolChoice(dom.mainSymbol)

  const updateMainType = (type: (typeof DOMOTICA_MAIN_TYPES)[number]) => {
    onChange({
      ...dom,
      mainDeviceType: type,
      mainSocketSymbol:
        type === 'socket'
          ? ((dom.mainSocketSymbol as SymbolKey | undefined) ?? 'socket_gnd_child')
          : dom.mainSocketSymbol,
      mainSwitchSymbol:
        type === 'switch'
          ? ((dom.mainSwitchSymbol as SymbolKey | undefined) ?? 'switch')
          : dom.mainSwitchSymbol,
      ...(type === 'symbol' ? { mainSymbol } : {}),
    })
  }

  const updateMainSocket = (updates: {
    symbol?: SymbolKey
    socketProps?: Endpoint['socketProps']
  }) => {
    onChange({
      ...dom,
      mainDeviceType: 'socket',
      mainSocketSymbol: updates.symbol ?? mainSocketSymbol,
      mainSocketProps: updates.socketProps ?? mainSocketProps,
    })
  }

  const updateMainSwitch = (updates: {
    symbol?: SymbolKey
    switchProps?: Endpoint['switchProps']
  }) => {
    onChange({
      ...dom,
      mainDeviceType: 'switch',
      mainSwitchSymbol: updates.symbol ?? mainSwitchSymbol,
      mainSwitchProps: updates.switchProps ?? mainSwitchProps,
    })
  }

  return (
    <>
      <div>
        <label className={labelClass}>{t('endpoints.domotica.mainType', 'Main device')}</label>
        <div className="mt-1 grid grid-cols-4 gap-1">
          {DOMOTICA_MAIN_TYPES.map((type) => {
            const selected = mainDeviceType === type
            const labelKey = `mainType_${type}`
            const iconSrc =
              type === 'socket'
                ? '/symbols/outlets/socket_gnd_child.svg'
                : type === 'switch'
                  ? '/symbols/switches/switch_1p.svg'
                  : type === 'symbol'
                    ? getSymbolById(mainSymbol)?.svgPath
                    : undefined
            return (
              <button
                key={type}
                type="button"
                aria-pressed={selected}
                onClick={() => updateMainType(type)}
                className={`flex min-w-0 flex-col items-center justify-center py-2 rounded-md border-2 text-xs font-medium transition-colors ${
                  selected
                    ? 'border-sky-500 bg-sky-50 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300'
                    : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-sky-300'
                }`}
              >
                <div className="h-8 flex items-center justify-center">
                  {iconSrc ? (
                    <img src={iconSrc} alt="" className="w-7 h-7 dark:invert" />
                  ) : (
                    <span className="text-gray-400 dark:text-gray-500 text-lg font-light" aria-hidden>
                      —
                    </span>
                  )}
                </div>
                <div className="mt-0.5 max-w-full break-words text-[10px] leading-tight text-center">
                  {t(`endpoints.domotica.${labelKey}`, labelKey)}
                </div>
              </button>
            )
          })}
        </div>
      </div>

      {mainDeviceType === 'symbol' && (
        <SymbolDropdown
          label={t('commandPalette.fields.asset', 'Symbol')}
          value={mainSymbol}
          onChange={(symbol) => onChange({ ...dom, mainDeviceType: 'symbol', mainSymbol: symbol })}
          options={DOMOTICA_MAIN_SYMBOLS.map((id) => ({
            value: id,
            label: t(`symbols.${id}`, id),
            iconSrc: getSymbolById(id)?.svgPath,
          }))}
        />
      )}

      {mainDeviceType === 'switch' && (
        <>
          <div>
            <SwitchTypeDropdown
              value={normalizeSwitchSymbol(mainSwitchSymbol)}
              onChangeSymbol={(sym) =>
                updateMainSwitch({
                  symbol: sym,
                })
              }
              options={[...SWITCH_TYPE_SYMBOLS, 'relay' as SymbolKey]}
            />
          </div>
          {mainSwitchSymbol === 'switch' && (
            <SwitchPolesGrid
              value={(mainSwitchProps.poles ?? 1) as 1 | 2 | 3}
              onChange={(poles) =>
                updateMainSwitch({
                  switchProps: { ...mainSwitchProps, poles },
                })
              }
            />
          )}
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={!!mainSwitchProps.verklikkerlamp}
              onChange={(e) =>
                updateMainSwitch({
                  switchProps: { ...mainSwitchProps, verklikkerlamp: e.target.checked },
                })
              }
              className="w-4 h-4 text-sky-600 border-gray-300 rounded focus:ring-sky-500 dark:bg-gray-700 dark:border-gray-600"
            />
            <span className="text-sm text-gray-700 dark:text-gray-300">
              {t('endpoints.switchVerklikkerlamp', 'Indicator light')}
            </span>
          </label>
        </>
      )}

      {mainDeviceType === 'socket' && (
        <>
          <SocketTypeGrid
            currentSymbol={normalizeSocketSymbol(mainSocketSymbol)}
            onChangeSymbol={(sym) =>
              updateMainSocket({
                symbol: sym,
              })
            }
          />
          <SocketSwitchGrid
            socketSymbol={normalizeSocketSymbol(mainSocketSymbol)}
            socketProps={mainSocketProps}
            onChange={(socketProps) => updateMainSocket({ socketProps })}
          />
        </>
      )}
    </>
  )
}
