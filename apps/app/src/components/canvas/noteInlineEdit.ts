import type Konva from 'konva'
import { requestInlineTextEdit } from './inlineTextEditBus'
import { anchorInLayerSpace } from './inlineTextEditAnchor'
import type { InlineTextEditorAnchor } from './inlineTextEditorGeometry'

/** Opens the inline editor over a box given in the coordinates of `node`. */
export function openInlineEditorOver(
  node: Konva.Node,
  box: InlineTextEditorAnchor,
  options: {
    text: string
    fontSize: number
    fontFamily: string
    color: string
    ariaLabel: string
    multiline?: boolean
    onCommit: (typed: string) => void
  }
): void {
  const stage = node.getStage()
  const world = node.getLayer()
  if (!stage || !world) return
  const { text, ...style } = options
  requestInlineTextEdit({ stage, world, anchor: anchorInLayerSpace(node, world, box), initialText: text, ...style })
}
