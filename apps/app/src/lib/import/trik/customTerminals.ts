/**
 * Terminals drawn as a custom picture (`CustomNode`), from before TRiK had its own clamp symbol.
 * The parts-list description says what the picture is (`Rijgklem L-N-PE`); every other node in the
 * file with exactly that picture is the same thing, also where the description was left out.
 */
import { TRIK_DEFAULT_STRIP_ID, type TrikTerminalNumber } from '@/lib/import/trik/trikTerminalNumber'

const TERMINAL_DESCRIPTION = /(?:rijg|aansluit|serie|doorgangs|aard|schroef|veer)klem|klemmenstro|terminal (?:block|strip)|borne de (?:jonction|raccordement)|\bbornier/i
const terminalPicturesByDocument = new WeakMap<Document, Set<string>>()

const isTerminalDescription = (node: Element) => TERMINAL_DESCRIPTION.test(node.getAttribute('BomOmschrijving') ?? '')

function terminalPictures(doc: Document): Set<string> {
  let pictures = terminalPicturesByDocument.get(doc)
  if (!pictures) {
    const nodes = Array.from(doc.getElementsByTagName('CustomNode'))
    const picture = (node: Element) => node.getAttribute('ImageAsBase64')?.trim() ?? ''
    pictures = new Set(nodes.filter(isTerminalDescription).map(picture).filter(Boolean))
    // A picture also described as something else says nothing by itself.
    for (const node of nodes) {
      if (node.getAttribute('BomOmschrijving')?.trim() && !isTerminalDescription(node)) pictures.delete(picture(node))
    }
    terminalPicturesByDocument.set(doc, pictures)
  }
  return pictures
}

export function isTrikCustomTerminal(element: Element): boolean {
  if (element.tagName !== 'CustomNode') return false
  if (element.getAttribute('BomOmschrijving')?.trim()) return isTerminalDescription(element)
  const picture = element.getAttribute('ImageAsBase64')?.trim()
  return !!picture && terminalPictures(element.ownerDocument).has(picture)
}

/** The terminal a custom clamp's address names: `O25` or `B29` (a deck letter before the number) or `25`. */
export function parseTrikCustomTerminalNumber(address: string | null | undefined): TrikTerminalNumber | undefined {
  const pin = Number(/^[A-Z]?(\d+)$/i.exec(address?.trim() ?? '')?.[1] ?? 0)
  return pin > 0 ? { stripId: TRIK_DEFAULT_STRIP_ID, pin } : undefined
}
