import { PAGE_MARGIN } from './pageSizes'

const MM_TO_PT = 72 / 25.4
/** Usual number position: 7 mm from the corner, below the content margin of ordinary pages. */
const USUAL_NUMBER_INSET_MM = 7
/** On a compact-margin page the info box reaches 8 mm from the corner, so the number sits in the 3 mm strip between a typical 5 mm printer limit and it. */
const COMPACT_NUMBER_BASELINE_MM = 5.4

/**
 * Adds subtle page numbers to longer exports, after all pages have been assembled.
 * `pageMarginsMm` maps a 1-based page number to a margin smaller than the usual one.
 */
export async function numberPdfPages(
  bytes: ArrayBuffer,
  pageMarginsMm: ReadonlyMap<number, number> = new Map(),
): Promise<Uint8Array<ArrayBuffer>> {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib')
  const document = await PDFDocument.load(bytes)
  const pages = document.getPages()
  if (pages.length <= 2) return new Uint8Array(bytes)

  const font = await document.embedFont(StandardFonts.Helvetica)
  const total = pages.length
  for (const [index, page] of pages.entries()) {
    const label = `${index + 1} / ${total}`
    const size = 8
    const width = font.widthOfTextAtSize(label, size)
    const pageMargin = pageMarginsMm.get(index + 1)
    const compact = pageMargin !== undefined && pageMargin < PAGE_MARGIN
    const inset = (compact ? pageMargin : USUAL_NUMBER_INSET_MM) * MM_TO_PT
    page.drawText(label, {
      x: page.getWidth() - inset - width,
      y: (compact ? COMPACT_NUMBER_BASELINE_MM : USUAL_NUMBER_INSET_MM) * MM_TO_PT,
      size,
      font,
      color: rgb(0.45, 0.45, 0.45),
    })
  }
  return new Uint8Array(await document.save())
}
