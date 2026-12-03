/**
 * Legs on a domotica module output. A cable can split in a junction box or terminal strip on an
 * output: symbols on a new leg stay ordinary children of that output (same module and output) and
 * also name the symbol their leg starts after. Without that field a symbol is on the main run.
 */
import type { Endpoint } from '@/types/schema'
import { isDrawnHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'

export interface DomoticaOutputLeg {
  /** Symbol the leg starts after; undefined for the main run of the output. */
  afterEndpointId?: string
  leg: number
  members: Endpoint[]
  /** Chain column of the first member; main run starts at 0. */
  column: number
  /** Row above the output's own row; 0 for the main run. */
  row: number
}

/** A leg may start after any symbol on a module output, as a fork may after any device of a circuit. */
export function canStartDomoticaLeg(endpoint: Pick<Endpoint, 'symbol' | 'domoticaChildProps'>): boolean {
  return !!endpoint.domoticaChildProps
}

/**
 * Splits one output's symbols (in chain order) into its main run followed by its legs, bottom row first.
 * A leg whose starting symbol is gone from the output joins the main run again.
 */
export function getDomoticaOutputLegs(children: readonly Endpoint[]): DomoticaOutputLeg[] {
  const ids = new Set(children.map((child) => child.id))
  // A leg that names the module itself taps the output wire at the module, before the first symbol.
  const moduleId = children[0]?.domoticaChildProps?.parentEndpointId
  if (moduleId) ids.add(moduleId)
  const main: Endpoint[] = []
  const groups = new Map<string, { afterEndpointId: string; leg: number; members: Endpoint[] }>()
  for (const child of children) {
    const fork = child.domoticaChildProps?.fork
    if (!fork || !ids.has(fork.afterEndpointId) || fork.afterEndpointId === child.id) { main.push(child); continue }
    const key = `${fork.afterEndpointId}:${fork.leg}`
    const group = groups.get(key) ?? { afterEndpointId: fork.afterEndpointId, leg: fork.leg, members: [] }
    group.members.push(child)
    groups.set(key, group)
  }
  const result: DomoticaOutputLeg[] = [{ leg: 0, members: main, column: 0, row: 0 }]
  const visit = (parent: DomoticaOutputLeg) => {
    // Taps further along go lower, so a leg's riser never crosses another leg.
    for (let position = parent.members.length - 1; position >= 0; position--) {
      const tap = parent.members[position]!
      const legs = [...groups.values()].filter((group) => group.afterEndpointId === tap.id).sort((a, b) => a.leg - b.leg)
      for (const group of legs) {
        const placed = { ...group, column: parent.column + position + 1, row: result.length }
        result.push(placed)
        visit(placed)
      }
    }
  }
  visit(result[0]!)
  // Legs on the output wire itself start at the first chain position, below every other tap.
  for (const group of [...groups.values()].filter((entry) => entry.afterEndpointId === moduleId).sort((a, b) => a.leg - b.leg)) {
    const placed = { ...group, column: 0, row: result.length }
    result.push(placed)
    visit(placed)
  }
  // Legs that only point at each other have no route from the module: keep their symbols visible.
  const reached = new Set(result.flatMap((leg) => leg.members.map((member) => member.id)))
  main.push(...children.filter((child) => !reached.has(child.id)))
  return result
}

/** The symbol each output child is fed from; undefined means straight from the module. */
export function getDomoticaOutputFeeds(children: readonly Endpoint[]): Map<string, string | undefined> {
  return new Map(getDomoticaOutputLegs(children).flatMap((leg) =>
    leg.members.map((member, index) => [member.id, leg.members[index - 1]?.id ?? leg.afterEndpointId] as const)))
}

export function nextDomoticaLegNumber(children: readonly Endpoint[], afterEndpointId: string): number {
  return 1 + Math.max(0, ...children.map((child) => child.domoticaChildProps?.fork?.afterEndpointId === afterEndpointId ? child.domoticaChildProps.fork.leg : 0))
}

/**
 * Output numbering of one module: every drawn line ending is numbered, so each leg gets a number of
 * its own. A vertical module reads top to bottom as drawn (the main run, drawn lowest, comes last); a
 * horizontal module reads left to right: the main run first, then the legs in the order they stand. `index` is zero-based; without legs it equals the output index.
 * `rootId` is the symbol that holds a typed label for that line (undefined: the output's first symbol).
 */
export function getDomoticaNumberedRows(
  endpoints: readonly Endpoint[],
  parentId: string
): { index: (outputIndex: number) => number; byEndpoint: Map<string, { index: number; rootId?: string }> } {
  const outputs = new Map<number, Endpoint[]>()
  for (const endpoint of endpoints) {
    const ref = endpoint.domoticaChildProps
    if (ref?.parentEndpointId === parentId) outputs.set(ref.outputIndex, [...(outputs.get(ref.outputIndex) ?? []), endpoint])
  }
  const horizontal = isDrawnHorizontalDomotica(endpoints.find((endpoint) => endpoint.id === parentId), endpoints)
  const split = [...outputs].map(([output, members]) => [output, getDomoticaOutputLegs(members)] as const)
  const index = (outputIndex: number) => outputIndex +
    split.reduce((extra, [output, legs]) => extra + (output < outputIndex ? legs.length - 1 : 0), 0)
  const byEndpoint = new Map<string, { index: number; rootId?: string }>()
  for (const [output, legs] of split) {
    // A vertical module draws its main run lowest, so it is numbered after the legs above it.
    ;[...legs].sort((a, b) => horizontal ? a.row - b.row : b.row - a.row).forEach((leg, position) => {
      for (const member of leg.members)
        byEndpoint.set(member.id, { index: index(output) + position, rootId: leg.row ? leg.members[0]!.id : undefined })
    })
  }
  return { index, byEndpoint }
}

/** Identifies the drawn line a symbol is on within its output. */
export function getDomoticaLineKey(endpoint: Pick<Endpoint, 'domoticaChildProps'>): string {
  const fork = endpoint.domoticaChildProps?.fork
  return fork ? `${fork.afterEndpointId}:${fork.leg}` : ''
}
