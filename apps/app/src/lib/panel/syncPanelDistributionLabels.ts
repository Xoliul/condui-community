import { walkPanels, findPanelById } from '@/lib/panel/panelTree'
import type { Panel } from '@/types/schema'

/**
 * A board symbol's label is derived from the board name. Importers that rename a board after its
 * symbol exists, and files saved by them, need the label brought back in line.
 * The board is identified by `panelId`, or for older symbols by the `PANEL` circuit that owns it;
 * never by name, since boards can share one.
 */
export function syncPanelDistributionLabels(panels: Panel[]): boolean {
  let changed = false
  for (const owner of walkPanels(panels)) {
    const circuits = [
      ...(owner.circuits ?? []),
      ...(owner.protections ?? []).flatMap((protection) => protection.circuits ?? []),
    ]
    for (const circuit of circuits) {
      for (const endpoint of circuit.endpoints ?? []) {
        if (endpoint.symbol !== 'panel_distribution') continue
        const board = endpoint.panelId
          ? findPanelById(panels, endpoint.panelId)
          : circuit.code === 'PANEL'
            ? owner
            : null
        if (!board || endpoint.label === board.name) continue
        endpoint.label = board.name
        changed = true
      }
    }
  }
  return changed
}
