import { getPanelDiagramId } from '@/lib/layout/bottomUpLayout'
import { fixEendraadWireLineCapsInExportSvg } from './eendraadWireSvgFix'
import { embedExternalImagesInExportSvg } from './exportSvgImageEmbed'
import { applyExportFontToSvg } from './fontPostProcessor'
import { injectPlanGraphicCatalogSvgsIntoExportSvg } from './planGraphicSvgInject'
import { renderSvgFromScene } from './renderSvgFromScene'
import { applyPreparedSceneThemeToSvg } from './sceneSvgTheme'
import { injectSymbolSvgsIntoExportSvg, replaceRasterSymbolImagesInExportSvg } from './symbolSvgInject'
import type { ExportContext, ExportScene, ExportTheme } from './types'

/** Diagram a one-wire scene belongs to, without its page suffix. */
export function getEendraadSceneDiagramId(scene: Pick<ExportScene, 'id'>): string {
  return scene.id.replace(/^eendraad-/, '').replace(/-slice-\d+$/, '')
}

/** The finished SVG of one scene: vector symbols, export theme and font applied, images embedded. */
export async function renderExportSceneSvg(
  scene: ExportScene,
  context: Pick<ExportContext, 'eendraadLayout'>,
  exportTheme: ExportTheme,
  renderTheme: ExportTheme,
): Promise<string> {
  // Normalize the Konva-rendered portion before injecting catalog vectors that are
  // already target-themed. This prevents a target light symbol color from being
  // reinterpreted as a source dark color when both palettes share a hex value.
  let svgString = await renderSvgFromScene(scene)
  if (scene.kind === 'eendraad') {
    const diagramId = getEendraadSceneDiagramId(scene)
    const panelLayout = context.eendraadLayout?.panels.find(
      (candidate) => getPanelDiagramId(candidate) === diagramId
    )
    svgString = fixEendraadWireLineCapsInExportSvg(svgString, {
      preserveRoundedThickCaps: panelLayout?.frameRole === 'supply',
      mainBus: panelLayout?.mainBus,
    })
  }
  svgString = applyPreparedSceneThemeToSvg(svgString, scene, exportTheme, renderTheme)
  if (scene.symbolExports?.length) {
    svgString = await injectSymbolSvgsIntoExportSvg(svgString, scene.symbolExports, exportTheme)
  }
  svgString = await replaceRasterSymbolImagesInExportSvg(svgString, exportTheme)
  if (scene.kind === 'sitplan' && scene.planGraphicExports?.length) {
    svgString = await injectPlanGraphicCatalogSvgsIntoExportSvg(svgString, scene.planGraphicExports)
  }
  svgString = applyExportFontToSvg(svgString)
  return embedExternalImagesInExportSvg(svgString)
}
