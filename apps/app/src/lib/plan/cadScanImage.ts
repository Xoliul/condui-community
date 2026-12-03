import { filterCadSvgLayers, isCadForegroundColor, type CadLayerInfo } from './cadLayers'
import { grayscaleSvgColors, svgContentToDataUrl } from '@/utils/planImageProcessing'

/** Layers that carry building structure; these win over the noise patterns below. */
const STRUCTURE_LAYER =
  /wall|muur|muren|mur\b|murs|wand|waende|wände|door|deur|porte|\btür|window|raam|ramen|fen[eê]tre|fenster|glaz|vitr|stair|trap|escalier|treppe|struct|gevel|facade|façade|fassade|column|kolom|poteau|pilaster/i

/**
 * Layers that only add noise for wall recognition: dimensions, text, grids, hatches,
 * furniture and fixtures, equipment, landscaping, title blocks and viewports (NL/EN/FR/DE).
 */
const NOISE_LAYER =
  /dim|maat|maten|bemaat|cote|cotation|bema[sß]|text|tekst|txt|\bnote|anno|label|titel|title|kader|frame|border|rand\b|cartouche|stamp|legend|legenda|revis|north|noord|nord\b|grid|raster|as(sen)?\b|axe|axis|achs|hatch|arcer|schraf|hachure|furn|meubel|mobilier|m[oö]bel|inrichting|equip|sanit|sanitair|fixture|plumb|loodgiet|kitchen|keuken|toilet|bath|bad\b|elec|elek|[eé]lectr|verlicht|light|lamp|socket|stopcont|tree|boom|plant|vegetat|garden|tuin|car\b|auto\b|vehicle|hvac|duct|pipe|leiding|defpoints|viewport|vport|symbol|symbool|sym\b|room|ruimte|kamer|piece|pi[eè]ce|raum|area|opp\b|surface|cloud|revision|markup|temp|hidden|construction|hulp|help|aux/i

export type CadScanLayerClass = 'structure' | 'noise'

export function classifyCadLayerForScan(name: string): CadScanLayerClass {
  if (STRUCTURE_LAYER.test(name)) return 'structure'
  return NOISE_LAYER.test(name) ? 'noise' : 'structure'
}

/** Names of the layers to leave out of the scan image. */
export function getCadScanExcludedLayers(layers: readonly CadLayerInfo[]): Set<string> {
  return new Set(layers.filter((layer) => classifyCadLayerForScan(layer.name) === 'noise')
    .map((layer) => layer.name))
}

function whitenToBlack(svg: string): string {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const fix = (value: string) => (isCadForegroundColor(value.trim()) ? '#000000' : value)
  for (const element of Array.from(doc.querySelectorAll('*'))) {
    for (const attribute of ['fill', 'stroke']) {
      const value = element.getAttribute(attribute)
      if (value) element.setAttribute(attribute, fix(value))
    }
    const style = element.getAttribute('style')
    if (style) {
      element.setAttribute('style', style.replace(/(fill|stroke)\s*:\s*([^;]+)/gi,
        (_all, prop: string, value: string) => `${prop}: ${fix(value)}`))
    }
  }
  for (const style of Array.from(doc.querySelectorAll('style'))) {
    style.textContent = (style.textContent ?? '').replace(/(fill|stroke)\s*:\s*([^;}]+)/gi,
      (_all, prop: string, value: string) => `${prop}: ${fix(value)}`)
  }
  return new XMLSerializer().serializeToString(doc)
}

/**
 * The SVG a wall scan should see: noise layers removed and everything drawn dark on white,
 * since CAD "foreground" white would vanish on the white scan background.
 */
export function prepareCadSvgForScan(svg: string, layers: readonly CadLayerInfo[]): string {
  const filtered = filterCadSvgLayers(svg, getCadScanExcludedLayers(layers))
  return whitenToBlack(grayscaleSvgColors(filtered))
}

/** Draws an SVG on white and returns a PNG data URL no larger than `maxSide` pixels. */
export async function rasterizeSvgForScan(svg: string, maxSide = 2400): Promise<string | null> {
  const image = new Image()
  image.decoding = 'async'
  const loaded = new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('The CAD drawing could not be rendered for scanning.'))
  })
  image.src = svgContentToDataUrl(svg)
  await loaded
  const naturalWidth = image.naturalWidth || image.width
  const naturalHeight = image.naturalHeight || image.height
  if (!naturalWidth || !naturalHeight) return null
  const scale = maxSide / Math.max(naturalWidth, naturalHeight)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(naturalWidth * scale))
  canvas.height = Math.max(1, Math.round(naturalHeight * scale))
  const context = canvas.getContext('2d')
  if (!context) return null
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(image, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/**
 * The pictures sent to the wall scan, one per page. A CAD page is a vector drawing, so it is
 * rendered without noise layers; the imported background keeps every layer the user chose.
 */
export async function buildWallScanImages(
  assets: ReadonlyArray<{ pageIndex: number; dataUrl?: string; svgContent?: string }>,
  pages: ReadonlyArray<{ pageIndex: number; cadLayers?: CadLayerInfo[] }>,
  fileName: string,
  isCad: boolean
): Promise<Array<{ pageIndex: number; dataUrl: string; name: string }>> {
  const images = await Promise.all(
    assets.map(async (asset) => {
      const layers = pages.find((page) => page.pageIndex === asset.pageIndex)?.cadLayers ?? []
      const dataUrl =
        isCad && asset.svgContent
          ? await rasterizeSvgForScan(prepareCadSvgForScan(asset.svgContent, layers))
          : asset.dataUrl
      return dataUrl
        ? [{ pageIndex: asset.pageIndex, dataUrl, name: `${fileName}-${asset.pageIndex + 1}` }]
        : []
    })
  )
  return images.flat()
}
