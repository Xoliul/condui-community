import { isTrikProtectionElement } from './shared'

/**
 * Where the head-of-installation supply chain (meter, protections) starts in a Trik document.
 *
 * Usually a supply cable (`Leiding`) sits directly under the StartNode and the chain hangs below it.
 * A file without a supply cable puts the first meter or protection directly under the StartNode; the
 * chain then starts at that StartNode and there is no cable to read.
 */
function isSupplyChainChild(child: Element): boolean {
  return isTrikProtectionElement(child) || child.tagName === 'Teller' || child.tagName === 'Verdeelbord'
}

export function findTrikSupplySpineStart(doc: Document): { start: Element | null; cable: Element | null } {
  const cable = doc.querySelector('RootNodes > StartNode > Children > Leiding')
  if (cable) return { start: cable, cable }
  for (const startNode of Array.from(doc.querySelectorAll('RootNodes > StartNode'))) {
    const children = Array.from(startNode.querySelector(':scope > Children')?.children ?? [])
    if (children.some(isSupplyChainChild)) return { start: startNode, cable: null }
  }
  return { start: null, cable: null }
}

/**
 * The next element of the supply chain below `cursor`: a protection, `Teller` or `Verdeelbord` hanging
 * straight below it, or one carried by the only `Leiding` whose children are all chain elements (a cable
 * between two supply devices). A circuit cable with symbols is never a continuation.
 */
export function nextTrikSupplySpineElement(cursor: Element): { element: Element; cable: Element | null } | undefined {
  const children = Array.from(cursor.querySelector(':scope > Children')?.children ?? [])
  const direct = children.find(isSupplyChainChild)
  if (direct) return { element: direct, cable: null }
  const carriers = children.filter(
    (child) => {
      if (child.tagName !== 'Leiding') return false
      const below = Array.from(child.querySelector(':scope > Children')?.children ?? [])
      return below.length > 0 && below.every(isSupplyChainChild)
    },
  )
  if (carriers.length !== 1) return undefined
  const cable = carriers[0]!
  const element = Array.from(cable.querySelector(':scope > Children')?.children ?? []).find(isSupplyChainChild)
  return element ? { element, cable } : undefined
}
