import type { Circuit, Endpoint } from '@/types/schema'
import { getDomoticaNumberedRows } from './domoticaForkLegs'
import { isDomoticaPassThroughSymbol } from './domoticaOutputProtection'
import {
  findDomoticaRowRoot,
  getDomoticaEndpointOutputLabel,
  getDomoticaOutputBaseLabel,
  resolveDomoticaRowLabel,
} from './domoticaRowLabel'

export interface DomoticaModuleLine {
  outputIndex: number
  /** One-based, as numbered on the diagram. */
  number: number
  /** Symbols on the line, in drawn order. */
  endpoints: Endpoint[]
  /** The symbol the line is addressed and named through: its last load. */
  primary: Endpoint | undefined
  /** The symbol that holds the typed name of the line. */
  root: Endpoint | undefined
  name: string
}

/** Every line of a module's outputs as drawn, empty ones included, so it can be shown as a map. */
export function getDomoticaModuleLines(
  circuit: Pick<Circuit, 'code' | 'endpoints'>,
  module: Endpoint,
): DomoticaModuleLine[] {
  const numbered = getDomoticaNumberedRows(circuit.endpoints, module.id)
  const base = getDomoticaOutputBaseLabel(module, circuit.code)
  const count = module.domoticaProps?.endpointCount ?? module.domoticaProps?.endpointChildEndpointIds?.length ?? 0
  return Array.from({ length: count }, (_, outputIndex) => {
    const byNumber = new Map<number, Endpoint[]>()
    for (const endpoint of circuit.endpoints) {
      const child = endpoint.domoticaChildProps
      if (child?.parentEndpointId !== module.id || child.outputGroup !== 'endpoint' || child.outputIndex !== outputIndex) continue
      const index = numbered.byEndpoint.get(endpoint.id)?.index ?? outputIndex
      byNumber.set(index, [...(byNumber.get(index) ?? []), endpoint])
    }
    if (byNumber.size === 0) {
      const index = numbered.index(outputIndex)
      return [{ outputIndex, number: index + 1, endpoints: [], primary: undefined, root: undefined,
        name: resolveDomoticaRowLabel(base, index, undefined) }]
    }
    return [...byNumber].map(([index, endpoints]) => {
      const primary = [...endpoints].reverse().find((entry) => !isDomoticaPassThroughSymbol(entry.symbol)) ?? endpoints.at(-1)!
      return { outputIndex, number: index + 1, endpoints, primary,
        root: findDomoticaRowRoot(circuit, primary), name: getDomoticaEndpointOutputLabel(circuit, primary) }
    })
  }).flat().sort((a, b) => a.number - b.number)
}
