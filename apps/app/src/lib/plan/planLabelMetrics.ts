/** Full Konva text box, including whitespace advances and a small scaled allowance. */
let measureCanvas: HTMLCanvasElement | null = null

/** Labels up to this many characters (circuit codes such as "A12") keep the full size. */
const FULL_SIZE_LABEL_CHARS = 6
const MIN_LONG_LABEL_FACTOR = 0.7

/**
 * Long free-text labels (a panel called "Tableau photovoltaïque") must not grow as large as a 2-3
 * character code when symbols grow with the plan, so they shrink with their longest line.
 */
export function fitLabelFontSize(text: string, fontSize: number): number {
  const longest = Math.max(0, ...text.split('\n').map((line) => line.length))
  if (longest <= FULL_SIZE_LABEL_CHARS) return fontSize
  return fontSize * Math.max(MIN_LONG_LABEL_FACTOR, Math.pow(FULL_SIZE_LABEL_CHARS / longest, 0.3))
}

/** Box of a label at its fitted font size; `fontSize` in the result is the size to draw it with. */
export function getLabelBoxSize(
  text: string,
  requestedFontSize: number,
  fontFamily: string
): { width: number; height: number; fontSize: number } {
  const fontSize = fitLabelFontSize(text, requestedFontSize)
  const lines = text.split('\n')
  const padding = fontSize / 6
  const fallbackWidth = Math.max(0, ...lines.map((line) => line.length * fontSize * 0.6))
  let width = fallbackWidth
  if (typeof document !== 'undefined') {
    measureCanvas ??= document.createElement('canvas')
    const ctx = measureCanvas.getContext('2d')
    if (ctx) {
      ctx.font = `${fontSize}px ${fontFamily}`
      width = Math.max(
        0,
        ...lines.map((line) => {
          const metrics = ctx.measureText(line)
          // Konva positions text using its advance width, not just the ink bounds.
          const inkWidth =
            (metrics.actualBoundingBoxLeft ?? 0) + (metrics.actualBoundingBoxRight ?? 0)
          return Math.max(metrics.width, inkWidth)
        })
      )
    }
  }
  return { width: width + padding, height: lines.length * fontSize + padding, fontSize }
}

/** Use the same margin to generate candidates and to check symbol collisions. */
export function getPlanLabelClearance(fontSize: number): number {
  return fontSize * 0.35
}
