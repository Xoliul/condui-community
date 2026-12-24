import type { Endpoint, SymbolKey } from '@/types/schema'
import { getSwitchDisplaySvgPath, getSymbolById } from '@/lib/symbols'

/** Symbols a domotica module can show in its frame when the main device is 'symbol'. */
export const DOMOTICA_MAIN_SYMBOLS = [
  'transformer',
  'rectifier',
  'light_point',
  'light_led',
  'light_spot',
  'motor',
  'ventilation',
  'heating',
  'door_lock',
] as const satisfies readonly SymbolKey[]

export type DomoticaMainSymbol = (typeof DOMOTICA_MAIN_SYMBOLS)[number]

export const DEFAULT_DOMOTICA_MAIN_SYMBOL: DomoticaMainSymbol = 'transformer'

function isDomoticaMainSymbol(symbol: SymbolKey): symbol is DomoticaMainSymbol {
  return (DOMOTICA_MAIN_SYMBOLS as readonly SymbolKey[]).includes(symbol)
}

/** The symbol the picker shows: the stored one if it is offered, else the default. */
export function getDomoticaMainSymbolChoice(symbol: SymbolKey | undefined): DomoticaMainSymbol {
  return symbol && isDomoticaMainSymbol(symbol) ? symbol : DEFAULT_DOMOTICA_MAIN_SYMBOL
}

/** Artwork drawn inside the module frame, or null when there is none. Drawing only. */
export function getDomoticaMainDeviceSvgPath(domoticaProps: Endpoint['domoticaProps']): string | null {
  switch (domoticaProps?.mainDeviceType) {
    case 'switch':
      return domoticaProps.mainSwitchSymbol
        ? getSwitchDisplaySvgPath(domoticaProps.mainSwitchSymbol, domoticaProps.mainSwitchProps)
        : null
    case 'socket':
      return domoticaProps.mainSocketSymbol
        ? getSymbolById(domoticaProps.mainSocketSymbol)?.svgPath ?? null
        : null
    case 'symbol': {
      const symbol = domoticaProps.mainSymbol ?? DEFAULT_DOMOTICA_MAIN_SYMBOL
      return isDomoticaMainSymbol(symbol) ? getSymbolById(symbol)?.svgPath ?? null : null
    }
    default:
      return null
  }
}
