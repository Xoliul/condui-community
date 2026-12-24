import Konva from 'konva'

type KonvaSceneContextWithNativeCanvas = {
  _context?: CanvasRenderingContext2D
}

type KonvaImagePrototypeWithSceneFunc = typeof Konva.Image.prototype & {
  _sceneFunc?: (this: Konva.Image, ctx: KonvaSceneContextWithNativeCanvas) => void
  __hqPatched?: boolean
}

/**
 * `drawImage` throws on a source that failed to load and on an empty canvas, which takes down the
 * whole layer draw. A source that is merely still loading draws nothing and is left alone.
 */
export function isUndrawableImageSource(source: unknown): boolean {
  if (!source) return false
  const { complete, naturalWidth, width, height } = source as {
    complete?: boolean
    naturalWidth?: number
    width?: number
    height?: number
  }
  if (complete !== undefined) return complete && naturalWidth === 0
  return width === 0 || height === 0
}

// Patch Konva.Image to use medium-quality image smoothing.
// Setting the property on the Layer canvas context via useEffect gets lost
// when Konva resets context state (canvas resize triggers full state reset).
// This patch applies the property right before each drawImage call.
const imagePrototype = Konva.Image.prototype as KonvaImagePrototypeWithSceneFunc
const _origImageScene = imagePrototype._sceneFunc
if (_origImageScene && !imagePrototype.__hqPatched) {
  imagePrototype.__hqPatched = true
  imagePrototype._sceneFunc = function (this: Konva.Image, ctx: KonvaSceneContextWithNativeCanvas) {
    if (isUndrawableImageSource(this.image())) return
    const native = ctx._context
    if (native) {
      native.imageSmoothingEnabled = true
      native.imageSmoothingQuality = 'medium'
    }
    _origImageScene.call(this, ctx)
  }
}
