import type { InlineEditorNodeLike, InlineEditorStageLike, InlineTextEditorAnchor } from './inlineTextEditorGeometry'
import type { InlineTextEditorStyle } from './InlineTextEditor'

/** What a canvas passes to open the inline text editor over one of its labels. */
export interface InlineTextEditRequest extends Omit<InlineTextEditorStyle, 'ariaLabel'> {
  stage: InlineEditorStageLike
  /** Node whose transform maps `anchor` to pixels, normally the layer that carries the camera. */
  world: InlineEditorNodeLike
  anchor: InlineTextEditorAnchor
  initialText: string
  ariaLabel: string
  onCommit: (text: string) => void
}

type Listener = (request: InlineTextEditRequest) => void
const listeners = new Set<Listener>()

/**
 * Opens the one inline text editor of the page. Read-only gating stays with the caller: a canvas
 * that cannot edit the project never calls this. Without a mounted `InlineTextEditHost` it does nothing.
 */
export function requestInlineTextEdit(request: InlineTextEditRequest): void {
  for (const listener of listeners) listener(request)
}

export function subscribeInlineTextEdit(listener: Listener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
