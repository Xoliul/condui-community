import type { CableRouteCategory } from '@/lib/cableRouting/estimateCableRoutes'
import type { SitplanSymbolCategory } from '@/lib/plan/symbolCategories'

/** The library's own symbol artwork for each situation-plan symbol group. */
export const SYMBOL_CATEGORY_ICONS: Record<SitplanSymbolCategory, string> = {
  sockets: '/symbols/outlets/socket_gnd_child.svg',
  lights: '/symbols/lighting/light_point.svg',
  switches: '/symbols/switches/switch_1p_icon.svg',
  panels: '/symbols/grid/panel_distribution.svg',
  fixedAppliances: '/symbols/appliances/washer.svg',
  dc: '/symbols/energy-conversion/symbol_DC.svg',
  energyConversion: '/symbols/energy-conversion/inverter.svg',
  earthing: '/symbols/grid/earthing.svg',
  other: '/symbols/domotica/domotica_icon.svg',
}

export const WIRE_CATEGORY_ICONS: Record<CableRouteCategory, string> = {
  lighting: SYMBOL_CATEGORY_ICONS.lights,
  sockets: SYMBOL_CATEGORY_ICONS.sockets,
  devices: SYMBOL_CATEGORY_ICONS.fixedAppliances,
  feeders: SYMBOL_CATEGORY_ICONS.panels,
  supply: '/symbols/grid/mains.svg',
  dc: SYMBOL_CATEGORY_ICONS.dc,
  earthing: SYMBOL_CATEGORY_ICONS.earthing,
  other: SYMBOL_CATEGORY_ICONS.other,
}
