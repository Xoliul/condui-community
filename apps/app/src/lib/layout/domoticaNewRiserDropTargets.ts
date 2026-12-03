/**
 * A new domotica module gets no row, fork or insert zones of its own (it uses the ordinary drop-zone hints),
 * but it may start a new riser: on a circuit whose horizontal module ends its trunk that is the only place
 * left for a second module. The riser is offered only where the circuit's layout matches the dragged entry,
 * since a circuit's modules are all vertical or all horizontal.
 */
import type { BottomUpLayoutResult } from './bottomUpLayout'
import type { BranchDropTargets } from './branchDropInteraction'
import type { LayoutTree } from './layoutTree'
import { collectNewRiserDropTargets } from './newRiserDropTargets'
import { isSupplyDropTargetForHorizontalDomotica } from './horizontalDomoticaDropGuard'
import { getCircuitDomoticaLayout } from '@/lib/eendraad/horizontalDomoticaTerminal'
import { isHorizontalDomoticaPreset } from '@/lib/library/libraryPresets'
import type { SymbolMetadata } from '@/lib/symbols'

export function collectDomoticaNewRiserDropTargets(
  layout: BottomUpLayoutResult,
  tree: LayoutTree,
  symbol: SymbolMetadata,
  zoom: number,
  result: BranchDropTargets
): void {
  const wanted = isHorizontalDomoticaPreset(symbol.id, symbol.searchPreset) ? 'horizontal' : 'vertical'
  const circuits = new Map(layout.panels.flatMap((panel) => panel.circuits.map((column) => [column.circuit.id, column.circuit] as const)))
  const before = result.intents.length
  collectNewRiserDropTargets(layout, zoom, [], result)
  const added = result.intents.splice(before)
  result.intents.push(...added.filter((intent) => {
    const circuit = intent.target.circuitId ? circuits.get(intent.target.circuitId) : undefined
    const current = circuit ? getCircuitDomoticaLayout(circuit) : null
    if (current && current !== wanted) return false
    return wanted !== 'horizontal' || !isSupplyDropTargetForHorizontalDomotica(tree, intent.target)
  }))
}
