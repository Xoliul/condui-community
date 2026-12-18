import { mapTrikElementToNode, trikElementId } from '@/lib/import/trik/parseNodes'
import { isTrikCustomTerminal, parseTrikCustomTerminalNumber } from '@/lib/import/trik/customTerminals'
import { parseTrikTerminalNumber, type TrikTerminalNumber } from '@/lib/import/trik/trikTerminalNumber'

/** Children of a breaker that are not loads of their own (protection, metering, boards, clamps, earthing). */
const NOT_A_DIRECT_LOAD = new Set([
  'Leiding', 'Nota', 'Aansluitklem', 'Teller', 'Verdeelbord', 'Beveiliging', 'Aardingsstrip', 'Aarding',
  'AutomatischeSchakelaar', 'Smeltveiligheid', 'Overspanningsbeveiliging',
])

export type TrikCircuitHead = {
  /** Where the walk of the circuit's loads starts: its first Leiding, or the breaker for loads hanging straight on it. */
  walkRoot?: Element
  /** The Leiding whose attributes are the circuit cable; absent for loads hanging straight on the breaker. */
  cableLeiding?: Element
  /** A connection clamp between the breaker and the Leiding: it sits on the shared trunk (position 0). */
  trunkClamp?: { id: string; terminalNumber?: TrikTerminalNumber }
}

/** A connection clamp, or a terminal drawn as a custom picture. */
const isTerminal = (element: Element): boolean => element.tagName === 'Aansluitklem' || isTrikCustomTerminal(element)

function terminalNumberOf(element: Element): TrikTerminalNumber | undefined {
  return element.tagName === 'Aansluitklem'
    ? parseTrikTerminalNumber(element.getAttribute('Tekst'))
    : parseTrikCustomTerminalNumber(element.getAttribute('Adres'))
}

const childrenOf = (element: Element): Element[] =>
  Array.from(element.querySelectorAll(':scope > Children > *')).filter((child) => child.tagName !== 'Nota')

/**
 * What a TRiK breaker feeds. Normally its first Leiding. Without one, a terminal (clamp or custom
 * terminal picture) whose only child is a Leiding becomes the trunk's terminal strip and that Leiding
 * the circuit cable, and loads hanging straight on the breaker (a light point, appliance or socket)
 * become the circuit's rows. A breaker that feeds nothing but one terminal ends on it: a trunk
 * terminal strip and no rows.
 */
export function resolveTrikCircuitHead(breaker: Element): TrikCircuitHead {
  const leiding = breaker.querySelector(':scope > Children > Leiding')
  if (leiding) return { walkRoot: leiding, cableLeiding: leiding }
  const children = childrenOf(breaker)
  for (const clamp of children.filter(isTerminal)) {
    const inner = childrenOf(clamp)
    if (inner.length === 1 && inner[0]!.tagName === 'Leiding') {
      return { walkRoot: inner[0], cableLeiding: inner[0], trunkClamp: { id: trikElementId(clamp), terminalNumber: terminalNumberOf(clamp) } }
    }
  }
  const [onlyChild] = children
  if (children.length === 1 && isTerminal(onlyChild!) && childrenOf(onlyChild!).length === 0) {
    return { trunkClamp: { id: trikElementId(onlyChild!), terminalNumber: terminalNumberOf(onlyChild!) } }
  }
  if (children.length > 0 && children.every((child) => !NOT_A_DIRECT_LOAD.has(child.tagName) && mapTrikElementToNode(child))) {
    return { walkRoot: breaker }
  }
  return {}
}
