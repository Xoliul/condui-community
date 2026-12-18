/**
 * Columns of a horizontal domotica module. Every output takes one column per line that stands on it:
 * its main run and every leg that splits off after a junction. A line holding a nested horizontal
 * module is as wide as that module, so the body, the ports of later outputs, the labels and the page
 * cuts all read the count here, derived from the circuit's endpoints.
 */
import type { Endpoint } from '@/types/schema'
import { getDomoticaOutputLegs, type DomoticaOutputLeg } from '@/lib/eendraad/domoticaForkLegs'
import {
  DOMOTICA_HORIZONTAL_BODY_HEIGHT,
  DOMOTICA_HORIZONTAL_CHAIN_STEP,
  DOMOTICA_HORIZONTAL_FEED_LEAD,
  DOMOTICA_HORIZONTAL_NESTED_LEAD,
  getHorizontalDomoticaChildOffset,
  getHorizontalDomoticaGeometry,
  getHorizontalDomoticaInset,
  getHorizontalDomoticaOutputCount,
  getHorizontalDomoticaUpwardExtent,
  isDrawnHorizontalDomotica,
  type HorizontalDomoticaGeometry,
  type HorizontalDomoticaPoint,
} from './domoticaHorizontalGeometry'
import { domoticaChainExtra, getDomoticaOutputSpacing } from './domoticaOutputWireLabel'
import { getFedOutputColumns } from './fedOutputColumns'

/** The direct children of `module`, grouped per output index. */
function groupOutputs(module: Pick<Endpoint, 'id'>, endpoints: readonly Endpoint[]): Map<number, Endpoint[]> {
  const outputs = new Map<number, Endpoint[]>()
  for (const endpoint of endpoints) {
    const ref = endpoint.domoticaChildProps
    if (ref?.parentEndpointId !== module.id) continue
    outputs.set(ref.outputIndex, [...(outputs.get(ref.outputIndex) ?? []), endpoint])
  }
  return outputs
}

/** Columns a line takes: one, or as many as the widest horizontal module standing on it. */
function getLineWidth(
  leg: DomoticaOutputLeg,
  endpoints: readonly Endpoint[],
  ancestry: ReadonlySet<string>
): number {
  return Math.max(
    1,
    ...leg.members.map((member) =>
      member.symbol === 'domotica' && isDrawnHorizontalDomotica(member, endpoints)
        ? sumColumns(member, endpoints, ancestry)
        : 1)
  )
}

function computeColumns(module: Endpoint, endpoints: readonly Endpoint[], ancestry: ReadonlySet<string>): number[] {
  const count = getHorizontalDomoticaOutputCount(module)
  if (ancestry.has(module.id)) return Array.from({ length: count }, () => 1)
  const nextAncestry = new Set(ancestry).add(module.id)
  const outputs = groupOutputs(module, endpoints)
  const fed = getFedOutputColumns(module)
  return Array.from({ length: count }, (_, index) =>
    (fed?.[index] ?? 0) + getDomoticaOutputLegs(outputs.get(index) ?? [])
      .reduce((sum, leg) => sum + getLineWidth(leg, endpoints, nextAncestry), 0))
}

function sumColumns(module: Endpoint, endpoints: readonly Endpoint[], ancestry: ReadonlySet<string>): number {
  return computeColumns(module, endpoints, ancestry).reduce((sum, value) => sum + value, 0)
}

/** Columns per output of `module` (main run, legs and nested modules), one entry per output. */
export function getHorizontalDomoticaColumns(module: Endpoint, endpoints: readonly Endpoint[]): number[] {
  return computeColumns(module, endpoints, new Set())
}

/**
 * Column offset of every line of output `outputIndex` from the output's own column, indexed by
 * `leg.row`: a line starts where the lines before it (in row order) end.
 */
export function getHorizontalDomoticaLineOffsets(
  module: Endpoint,
  endpoints: readonly Endpoint[],
  outputIndex: number,
  ancestry: ReadonlySet<string> = new Set()
): number[] {
  const next = new Set(ancestry).add(module.id)
  const legs = getDomoticaOutputLegs(groupOutputs(module, endpoints).get(outputIndex) ?? [])
  let column = 0
  return legs.map((leg) => {
    const offset = column
    column += getLineWidth(leg, endpoints, next)
    return offset
  })
}

/** Geometry of a horizontal module including the columns of its legs and nested modules. */
export function getHorizontalDomoticaModuleGeometry(
  module: Endpoint,
  anchor: HorizontalDomoticaPoint,
  endpoints: readonly Endpoint[]
): HorizontalDomoticaGeometry {
  return getHorizontalDomoticaGeometry(
    anchor,
    getHorizontalDomoticaOutputCount(module),
    getHorizontalDomoticaColumns(module, endpoints),
    getHorizontalDomoticaInset(module)
  )
}

/**
 * Centre of every symbol on the outputs of horizontal module `module`, keyed by endpoint id.
 * `anchor` is the module's feed point. A symbol stands `chainIndex` steps above its output's
 * first position, in the column of its line. A module that is drawn horizontal itself is placed
 * by its own ANCHOR (its feed point, below its body, so the body centre stands where a symbol
 * would), and the positions of its own children are included, recursively.
 * The one place that places them, so the layout and the labels agree.
 */
export function getHorizontalDomoticaChildPositions(
  module: Endpoint,
  branchEndpoints: readonly Endpoint[],
  anchor: HorizontalDomoticaPoint,
  ancestry: ReadonlySet<string> = new Set()
): Map<string, HorizontalDomoticaPoint> {
  const result = new Map<string, HorizontalDomoticaPoint>()
  if (ancestry.has(module.id)) return result
  const nextAncestry = new Set(ancestry).add(module.id)
  const rows = groupOutputs(module, branchEndpoints)
  const spacing = getDomoticaOutputSpacing(rows.values(), true, DOMOTICA_HORIZONTAL_CHAIN_STEP)
  const body = getHorizontalDomoticaModuleGeometry(module, { x: 0, y: 0 }, branchEndpoints)
  for (const [row, children] of rows) {
    const firstColumn = body.outputs[row]?.column ?? row
    const lineOffsets = getHorizontalDomoticaLineOffsets(module, branchEndpoints, row, ancestry)
    for (const leg of getDomoticaOutputLegs(children)) {
      leg.members.forEach((child, position) => {
        const chainIndex = leg.column + position
        const offset = getHorizontalDomoticaChildOffset(
          firstColumn + (lineOffsets[leg.row] ?? leg.row), chainIndex, spacing.lead + domoticaChainExtra(spacing, chainIndex))
        const point = { x: anchor.x + offset.x, y: anchor.y + offset.y }
        if (child.symbol === 'domotica' && isDrawnHorizontalDomotica(child, branchEndpoints)) {
          const nestedAnchor = {
            x: point.x,
            y: point.y - DOMOTICA_HORIZONTAL_NESTED_LEAD + DOMOTICA_HORIZONTAL_FEED_LEAD + DOMOTICA_HORIZONTAL_BODY_HEIGHT / 2,
          }
          result.set(child.id, nestedAnchor)
          for (const [id, nestedPoint] of getHorizontalDomoticaChildPositions(child, branchEndpoints, nestedAnchor, nextAncestry))
            result.set(id, nestedPoint)
        } else {
          result.set(child.id, point)
        }
      })
    }
  }
  return result
}

/**
 * Longest chain on any output of `module` among its direct children in `endpoints`. A leg starts at
 * its junction's chain position, so it reaches `leg.column + members`.
 */
export function getHorizontalDomoticaLongestChain(
  module: Pick<Endpoint, 'id'>,
  endpoints: readonly Endpoint[]
): number {
  return Math.max(
    1,
    ...[...groupOutputs(module, endpoints).values()].flatMap((children) =>
      getDomoticaOutputLegs(children).map((leg) => leg.column + leg.members.length))
  )
}

/**
 * Height above the anchor of everything `module` draws above its body: the highest child centre of
 * its chains, or the stub end of an empty output. A nested module counts with its own body and the
 * stubs above its outputs, and its children are counted through the same positions.
 */
export function getHorizontalDomoticaUpwardReach(module: Endpoint, endpoints: readonly Endpoint[]): number {
  const rows = groupOutputs(module, endpoints)
  const spacing = getDomoticaOutputSpacing(rows.values(), true, DOMOTICA_HORIZONTAL_CHAIN_STEP)
  const chain = getHorizontalDomoticaLongestChain(module, endpoints)
  let reach = getHorizontalDomoticaUpwardExtent(chain, spacing.lead + domoticaChainExtra(spacing, chain - 1))
  for (const [id, point] of getHorizontalDomoticaChildPositions(module, endpoints, { x: 0, y: 0 })) {
    const nested = endpoints.find((endpoint) => endpoint.id === id)
    reach = Math.max(reach, -point.y +
      (nested?.symbol === 'domotica' ? getHorizontalDomoticaUpwardExtent(1, spacing.lead) : 0))
  }
  return reach
}
