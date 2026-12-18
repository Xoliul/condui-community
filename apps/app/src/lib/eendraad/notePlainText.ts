import { htmlToSegments, isNoteHtml } from '@/utils/noteMarkdown'

const lineText = (content: string) =>
  htmlToSegments(content, 12).map((line) => line.segments.map((segment) => segment.text).join(''))

/** What the plain inline editor shows for a free note: legacy markdown as typed, rich text without its markup. */
export function noteToEditableText(content: string): string {
  return isNoteHtml(content) ? lineText(content).join('\n') : content
}

const escapeHtml = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/**
 * The note content after an inline edit. Paragraphs whose text is unchanged keep their formatting;
 * only the edited lines become plain.
 */
export function applyNoteTextEdit(content: string, typed: string): string {
  if (!isNoteHtml(content)) return typed
  const doc = document.implementation.createHTMLDocument('')
  doc.body.innerHTML = content
  const originals = Array.from(doc.body.children)
    .filter((block) => block.tagName === 'P')
    .map((block) => ({ html: block.outerHTML, lines: lineText(block.outerHTML) }))
  const lines = typed.split('\n')
  const blocks: string[] = []
  let index = 0
  while (index < lines.length) {
    const match = originals.findIndex((original) =>
      original.lines.every((line, offset) => lines[index + offset] === line)
    )
    if (match >= 0) {
      const [original] = originals.splice(match, 1)
      blocks.push(original!.html)
      index += original!.lines.length
    } else {
      blocks.push(`<p>${escapeHtml(lines[index]!)}</p>`)
      index += 1
    }
  }
  return blocks.join('')
}
