/** Rectangle in the coordinate space of the node whose transform is used (stage or world layer). */
export interface InlineTextEditorAnchor {
  x: number
  y: number
  width: number
  height: number
}

export interface InlineEditorTransformLike {
  point(point: { x: number; y: number }): { x: number; y: number }
  getMatrix(): number[]
}

/** The part of a Konva node the editor needs; `Konva.Stage` and `Konva.Layer` satisfy it. */
export interface InlineEditorNodeLike {
  getAbsoluteTransform(): InlineEditorTransformLike
  on(events: string, handler: () => void): unknown
  off(events: string, handler: () => void): unknown
}

export interface InlineEditorStageLike extends InlineEditorNodeLike {
  container(): HTMLElement
}

export const INLINE_EDITOR_MIN_WIDTH_PX = 48

export interface InlineEditorBox {
  left: number
  top: number
  width: number
  height: number
  scale: number
}

/** Maps a world-space anchor to fixed page pixels, honoring stage scale, pan and container offset. */
export function computeInlineEditorBox(
  transform: InlineEditorTransformLike,
  containerRect: { left: number; top: number },
  anchor: InlineTextEditorAnchor
): InlineEditorBox {
  const [a = 1, b = 0, c = 0, d = 1] = transform.getMatrix()
  const scaleX = Math.hypot(a, b) || 1
  const scaleY = Math.hypot(c, d) || 1
  const topLeft = transform.point({ x: anchor.x, y: anchor.y })
  return {
    left: containerRect.left + topLeft.x,
    top: containerRect.top + topLeft.y,
    width: anchor.width * scaleX,
    height: anchor.height * scaleY,
    scale: scaleY,
  }
}

