/**
 * Rows a branch needs above its own row: for a domotica module one per output, for a clamp meter the height
 * of its waiting coils. The branch pass reserves this height and the column split counts it, so a branch
 * weighs as much as it draws.
 */
import type { Endpoint } from '@/types/schema'
import {
  DOMOTICA_MAX_ENDPOINT_OUTPUTS,
  DOMOTICA_MIN_ENDPOINT_OUTPUTS,
  DOMOTICA_OUTPUT_SPACING,
} from '@/lib/domoticaLayout'
import { getDomoticaOutputOffset, getDomoticaOutputSpan } from './domoticaOutputWireLabel'
import { isDrawnHorizontalDomotica } from './domoticaHorizontalGeometry'
import { getHorizontalDomoticaUpwardReach } from './domoticaHorizontalColumns'
import { getParkedCoilsRise } from './clampParkedCoils'

/** Counted in domotica output rows (`DOMOTICA_OUTPUT_SPACING`). */
export function getBranchExtraRows(branchEndpoints: Endpoint[], perOutput = false): number {
  const coilRise = Math.max(0, ...branchEndpoints.map(getParkedCoilsRise))
  return Math.max(getDomoticaExtraRows(branchEndpoints, perOutput), Math.ceil(coilRise / DOMOTICA_OUTPUT_SPACING))
}

function getDomoticaExtraRows(branchEndpoints: Endpoint[], perOutput: boolean): number {
  const domotica = branchEndpoints.find((ep) => ep.symbol === 'domotica' && !ep.domoticaChildProps)
  if (!domotica) return 0
  const byParent = new Map<string, Endpoint[]>()
  for (const endpoint of branchEndpoints) {
    const parentId = endpoint.domoticaChildProps?.parentEndpointId
    if (!parentId) continue
    const children = byParent.get(parentId) ?? []
    children.push(endpoint)
    byParent.set(parentId, children)
  }
  const visit = (module: Endpoint, inputRow: number, ancestry: Set<string>): number => {
    if (ancestry.has(module.id)) return inputRow
    const nextAncestry = new Set(ancestry).add(module.id)
    if (isDrawnHorizontalDomotica(module, branchEndpoints)) {
      // The body sits above the feed and its children above the body: reserve the height of everything
      // drawn above it, nested horizontal modules and their children included.
      return inputRow + Math.ceil(getHorizontalDomoticaUpwardReach(module, branchEndpoints) / DOMOTICA_OUTPUT_SPACING)
    }
    const endpointCount = Math.max(
      DOMOTICA_MIN_ENDPOINT_OUTPUTS,
      Math.min(
        DOMOTICA_MAX_ENDPOINT_OUTPUTS,
        Math.trunc(module.domoticaProps?.endpointCount ?? DOMOTICA_MIN_ENDPOINT_OUTPUTS)
      )
    )
    // Counted in standard rows: a module with captions or markers has taller output rows.
    const firstOutputRow = inputRow + (perOutput ? endpointCount - 1
      : Math.ceil((getDomoticaOutputSpan(module, endpointCount)) / DOMOTICA_OUTPUT_SPACING))
    return (byParent.get(module.id) ?? []).reduce((maxRow, child) => {
      if (child.symbol !== 'domotica') return maxRow
      // The chained module starts at its output's drawn height, which legs and captions move.
      const childInputRow = firstOutputRow - (perOutput ? child.domoticaChildProps?.outputIndex ?? 0
        : Math.floor(getDomoticaOutputOffset(module, child.domoticaChildProps?.outputIndex ?? 0) / DOMOTICA_OUTPUT_SPACING))
      return Math.max(maxRow, visit(child, childInputRow, nextAncestry))
    }, firstOutputRow)
  }
  return visit(domotica, 0, new Set())
}
