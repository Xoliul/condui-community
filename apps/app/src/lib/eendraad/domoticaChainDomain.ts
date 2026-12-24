import type { TFunction } from 'i18next'
import { getSymbolById } from '@/lib/symbols'
import type { Circuit } from '@/types/schema'
import type { DropBehaviorCallbacks, DropBehaviorProject } from './dropBehaviorModel'
import { checkDomainForConversion } from './dropWireDomain'

/**
 * The drop refusal for a converter that a chain move would leave on the wrong supply. Judged on the
 * chained result: followers travel along, so a rectifier moved with its DC-DC converter still feeds it.
 */
export function getChainedConverterRefusal(
  project: DropBehaviorProject,
  chained: Circuit,
  movedIds: readonly string[],
  t: TFunction,
): string | undefined {
  let refusal: string | undefined
  const callbacks = {
    getCircuitById: () => chained,
    onDropRejected: (message: string) => { refusal = message },
  } as Partial<DropBehaviorCallbacks> as DropBehaviorCallbacks
  for (const endpointId of movedIds) {
    const symbol = getSymbolById(chained.endpoints.find((endpoint) => endpoint.id === endpointId)?.symbol ?? '')
    if (!symbol) continue
    const target = { type: 'endpoint' as const, circuitId: chained.id, endpointId,
      domoticaChildDropIntent: 'insertBefore' as const }
    if (!checkDomainForConversion(target, project, symbol, t, callbacks)) return refusal
  }
  return undefined
}
