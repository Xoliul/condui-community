import type { Endpoint } from '@/types/schema'
import {
  getDomoticaOutputBaseLabel,
  isDomoticaRowLabelVisible,
  resolveDomoticaRowLabel,
} from '@/lib/eendraad/domoticaRowLabel'
import { getDomoticaNumberedRows, getDomoticaOutputLegs } from '@/lib/eendraad/domoticaForkLegs'
import { measureSymbolLabelTextWidth } from '@/lib/symbolLabelTextWidth'
import {
  DOMOTICA_HORIZONTAL_COLUMN_WIDTH,
  DOMOTICA_HORIZONTAL_LABEL_FONT_SIZE,
  DOMOTICA_HORIZONTAL_LABEL_GAP,
  DOMOTICA_HORIZONTAL_LABEL_RISE,
  isDrawnHorizontalDomotica,
} from './domoticaHorizontalGeometry'
import {
  getHorizontalDomoticaChildPositions,
  getHorizontalDomoticaLineOffsets,
  getHorizontalDomoticaModuleGeometry,
} from './domoticaHorizontalColumns'
import { DOMOTICA_LEG_RISER_OFFSET } from './domoticaLegConstants'

/** Upright number label of one output (or leg) of a horizontal module ("F1.1"), painted beside its wire. */
export interface HorizontalDomoticaOutputLabel {
  /** Stable id of the label: module id plus output index (and leg row). */
  id: string
  moduleId: string
  outputIndex: number
  /** Row of the leg the label belongs to; 0 (or absent) for the output's own line. */
  legRow?: number
  /** Endpoint that carries the row's label override; absent for an output with nothing on it. */
  rootEndpointId?: string
  /** Left edge of the text. */
  x: number
  /** Vertical centre of the text line. */
  y: number
  text: string
}

/**
 * Output labels of `module` (every output, occupied or not, and every leg), reusing the vertical
 * module's row label rules: the generated `{module label}.{n}` text, a per-row override stored on
 * the first device of the line, and the per-row visibility toggle. Lines are numbered as
 * `getDomoticaNumberedRows` does. An output's label stands beside the wire above the body; a leg's
 * label under the connector that leaves the main run, beside the leg's own wire. `position` is the
 * module element's anchor (`x` of the first output column, `y` of the branch wire).
 */
export function getHorizontalDomoticaOutputLabels(
  module: Endpoint,
  branchEndpoints: readonly Endpoint[],
  position: { x: number; y: number },
  circuitCode: string
): HorizontalDomoticaOutputLabel[] {
  if (!isDrawnHorizontalDomotica(module, branchEndpoints)) return []
  const body = getHorizontalDomoticaModuleGeometry(module, position, branchEndpoints)
  const base = getDomoticaOutputBaseLabel(module, circuitCode)
  const slots = module.domoticaProps?.endpointChildEndpointIds ?? []
  const numbered = getDomoticaNumberedRows([...branchEndpoints], module.id)
  const children = branchEndpoints.filter((candidate) => candidate.domoticaChildProps?.parentEndpointId === module.id)
  const positions = children.some((child) => child.domoticaChildProps?.fork)
    ? getHorizontalDomoticaChildPositions(module, branchEndpoints, position) : null
  return body.outputs.flatMap((port) => {
    const legs = getDomoticaOutputLegs(children.filter((child) => child.domoticaChildProps?.outputIndex === port.index))
    const lineOffsets = getHorizontalDomoticaLineOffsets(module, branchEndpoints, port.index)
    return legs.flatMap((leg) => {
      const root = leg.row
        ? leg.members[0]
        : branchEndpoints.find((candidate) => candidate.id === slots[port.index])
      if (root && !isDomoticaRowLabelVisible(root)) return []
      // A leg on the output wire itself: its label stands on the output-label row, under its connector.
      const onOutputWire = leg.afterEndpointId === module.id
      const tap = leg.afterEndpointId && !onOutputWire ? positions?.get(leg.afterEndpointId) : undefined
      if (leg.row && !tap && !onOutputWire) return []
      return [
        {
          id: leg.row ? `${module.id}:output:${port.index}:leg:${leg.row}` : `${module.id}:output:${port.index}`,
          moduleId: module.id,
          outputIndex: port.index,
          ...(leg.row ? { legRow: leg.row } : {}),
          ...(root ? { rootEndpointId: root.id } : {}),
          x: port.x + (lineOffsets[leg.row] ?? leg.row) * DOMOTICA_HORIZONTAL_COLUMN_WIDTH + DOMOTICA_HORIZONTAL_LABEL_GAP,
          // Under the connector: above it the leg's first symbol stands too close.
          y: tap ? tap.y - DOMOTICA_LEG_RISER_OFFSET + DOMOTICA_HORIZONTAL_LABEL_RISE : port.y - DOMOTICA_HORIZONTAL_LABEL_RISE,
          text: resolveDomoticaRowLabel(base, numbered.index(port.index) + leg.row, root?.domoticaRowLabel),
        },
      ]
    })
  })
}

/** Painted width of an output label, the same estimate the circuit envelope uses. */
export function measureHorizontalDomoticaOutputLabel(label: Pick<HorizontalDomoticaOutputLabel, 'text'>): number {
  return measureSymbolLabelTextWidth(label.text, 'Figtree', DOMOTICA_HORIZONTAL_LABEL_FONT_SIZE)
}

/** A cut stays this far right of a wire (the child symbol standing on it) and left of the next wire. */
const CUT_SYMBOL_HALF_WIDTH = 12
const CUT_NEXT_WIRE_CLEARANCE = 3

/**
 * X positions where a page of a PDF export may cut through a module wider than one sheet: between
 * two lines (outputs and their legs alike), right of everything the previous line draws and left of
 * the next line's wire, so no label, wire or child symbol is split. A nested horizontal module is
 * part of its line and is never cut: its columns, wires and labels all count as that line's span.
 * Two lines are separated by one cut at most; pairs whose label reaches the next wire offer none.
 */
export function getHorizontalDomoticaPageCutPoints(
  module: Endpoint,
  branchEndpoints: readonly Endpoint[],
  position: { x: number; y: number },
  circuitCode: string
): number[] {
  if (!isDrawnHorizontalDomotica(module, branchEndpoints)) return []
  const body = getHorizontalDomoticaModuleGeometry(module, position, branchEndpoints)
  const labels = getHorizontalDomoticaOutputLabels(module, branchEndpoints, position, circuitCode)
  // Labels of the nested modules stand inside the span of the line they are on.
  const nestedLabels = [...getHorizontalDomoticaChildPositions(module, branchEndpoints, position)].flatMap(([id, anchor]) => {
    const nested = branchEndpoints.find((endpoint) => endpoint.id === id)
    return nested?.symbol === 'domotica' ? getHorizontalDomoticaOutputLabels(nested, branchEndpoints, anchor, circuitCode) : []
  })
  const lines = body.outputs.flatMap((port) => {
    const offsets = getHorizontalDomoticaLineOffsets(module, branchEndpoints, port.index)
    return offsets.map((offset, row) => {
      const columns = (offsets[row + 1] ?? body.columns[port.index] ?? offset + 1) - offset
      const x = port.x + offset * DOMOTICA_HORIZONTAL_COLUMN_WIDTH
      return { x, lastX: x + (columns - 1) * DOMOTICA_HORIZONTAL_COLUMN_WIDTH, right: x + columns * DOMOTICA_HORIZONTAL_COLUMN_WIDTH }
    })
  })
  const cuts: number[] = []
  lines.forEach((line, index) => {
    const next = lines[index + 1]
    if (!next) return
    const labelRight = [...labels, ...nestedLabels].reduce(
      (right, label) => label.x >= line.x && label.x < line.right
        ? Math.max(right, label.x + measureHorizontalDomoticaOutputLabel(label)) : right, 0)
    const clearLeft = Math.max(line.lastX + CUT_SYMBOL_HALF_WIDTH, labelRight)
    const clearRight = next.x - CUT_NEXT_WIRE_CLEARANCE
    if (clearLeft < clearRight) cuts.push((clearLeft + clearRight) / 2)
  })
  return cuts
}
