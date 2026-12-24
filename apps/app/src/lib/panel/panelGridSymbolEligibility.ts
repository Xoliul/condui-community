const OPTIONAL_PANEL_ENDPOINT_SYMBOLS = new Set([
  'domotica',
  'energy_meter',
  'relay',
  'transformer',
  'rectifier',
  'inverter',
  'dc_dc_converter',
])

/** Batteries, generators, solar panels and DC rails stand beside a board, never in it. */
export function isNeverPanelObject(device: { type: string; symbol: string }): boolean {
  return (
    ['storage', 'generation', 'dc_bus'].includes(device.type) ||
    ['battery', 'solar_panel', 'dc_bus'].includes(device.symbol)
  )
}

/** Symbols whose endpoint representation may be shown in the distribution-panel grid. */
export function symbolCanAppearInPanelGrid(symbol: string | undefined): boolean {
  return symbol != null && OPTIONAL_PANEL_ENDPOINT_SYMBOLS.has(symbol)
}
