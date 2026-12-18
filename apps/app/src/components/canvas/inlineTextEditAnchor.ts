import type { InlineTextEditorAnchor } from './inlineTextEditorGeometry'

interface TransformLike {
  point(point: { x: number; y: number }): { x: number; y: number }
  copy(): TransformLike
  invert(): TransformLike
}
interface AnchorNode {
  getAbsoluteTransform(): TransformLike
}

/**
 * A box given in `node`'s own coordinates, expressed in `layer`'s coordinates. The inline editor maps
 * anchors through the layer that carries the camera, while labels may sit inside translated or
 * rotated groups; the editor stays horizontal and is centred on the painted text.
 */
export function anchorInLayerSpace(node: AnchorNode, layer: AnchorNode, local: InlineTextEditorAnchor): InlineTextEditorAnchor {
  const toLayer = layer.getAbsoluteTransform().copy().invert()
  const center = toLayer.point(
    node.getAbsoluteTransform().point({ x: local.x + local.width / 2, y: local.y + local.height / 2 })
  )
  return { x: center.x - local.width / 2, y: center.y - local.height / 2, width: local.width, height: local.height }
}
