import { getSymbolById } from '@/lib/symbols'
import { symbolCanAppearInPanelGrid } from '@/lib/panel/panelGridSymbolEligibility'
import { getEndpointTypeFromSymbol } from '@/utils/symbolMapping'
import { isTelecomOutletSymbolId } from '@/lib/projectV2/telecomOutletConstants'

const SITUATION_PLAN_EXCLUDED_SYMBOLS = new Set(['domotica', 'energy_meter', 'contact'])
// These symbols may have plan placements when created from their electrical context, but the
// plan library's generic circuit assignment cannot create them with valid topology/domain data.
const SITUATION_PLAN_LIBRARY_DROP_EXCLUDED_SYMBOLS = new Set([
  'rotating_switch',
  'dc_dc_converter',
  'solar_panel',
  'battery',
])
const OPTIONAL_SITUATION_PLAN_SYMBOLS = new Set([
  'transformer',
  'rectifier',
  'inverter',
  'dc_dc_converter',
  'solar_panel',
  'battery',
  'rotating_switch',
])

export function canSymbolAppearOnSituationPlan(symbolId: string | undefined): boolean {
  if (!symbolId || SITUATION_PLAN_EXCLUDED_SYMBOLS.has(symbolId)) return false

  const symbol = getSymbolById(symbolId)
  return symbol?.scope === 'situatieplan' || symbol?.scope === 'both'
}

/** Whether the plan library can create this symbol through its generic circuit picker. */
export function canSymbolBeAddedFromSituationPlanLibrary(symbolId: string | undefined): boolean {
  return (
    !!symbolId &&
    canSymbolAppearOnSituationPlan(symbolId) &&
    !SITUATION_PLAN_LIBRARY_DROP_EXCLUDED_SYMBOLS.has(symbolId)
  )
}

/** Library symbols the plan drop places without a circuit assignment. */
const PLAN_DROP_WITHOUT_CIRCUIT_SYMBOLS = new Set(['earthing', 'note', 'panel_distribution'])

/**
 * Cheap, pure check for "can this library symbol be dropped on the situation plan right now":
 * used while dragging to show the not-allowed state before the drop. It mirrors the early exits of
 * the plan drop (symbol excluded, no endpoint type, no board to assign a circuit on); refusals
 * that depend on the target circuit's contents can only be known on drop.
 */
export function canDropLibrarySymbolOnSituationPlan(
  symbolId: string | undefined,
  context: { hasBoard: boolean }
): boolean {
  if (!canSymbolBeAddedFromSituationPlanLibrary(symbolId)) return false
  if (PLAN_DROP_WITHOUT_CIRCUIT_SYMBOLS.has(symbolId!) || isTelecomOutletSymbolId(symbolId!)) return true
  const symbol = getSymbolById(symbolId!)
  return !!symbol && !!getEndpointTypeFromSymbol(symbol) && context.hasBoard
}

/** Whether `plan.placeSymbol` can add this symbol as a circuit endpoint. */
export function canSymbolBePlacedOnSituationPlanCircuit(symbolId: string | undefined): boolean {
  return canSymbolBeAddedFromSituationPlanLibrary(symbolId) && symbolId !== 'note' && !isTelecomOutletSymbolId(symbolId!)
}

/** Whether absence from the situation plan is a data-integrity problem. */
export function symbolRequiresSituationPlanPlacement(symbolId: string | undefined): boolean {
  return (
    !!symbolId &&
    canSymbolAppearOnSituationPlan(symbolId) &&
    !isTelecomOutletSymbolId(symbolId) &&
    !symbolCanAppearInPanelGrid(symbolId) &&
    !OPTIONAL_SITUATION_PLAN_SYMBOLS.has(symbolId)
  )
}

/** Virtual one-wire elements: never get a plan placement or a panel module. */
export function isVirtualOneWireOnlySymbol(symbolId: string | undefined): boolean {
  return symbolId === 'contact'
}
