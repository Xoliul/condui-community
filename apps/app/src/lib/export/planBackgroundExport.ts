import type Konva from 'konva'
import { PLAN_BACKGROUND_FLOOR_ATTR } from '@/lib/plan/graphicElements'
import { useProjectStore } from '@/stores/projectStore'
import { isProjectAssetRef } from '@/lib/projectStorage/projectAssetBlobs'
import type { ExportDiagnostic } from './types'

export function isFloorPlanBackgroundDarkModeAware(floorId: string): boolean {
  const floor = useProjectStore.getState().getFloorById(floorId)
  if (!floor) return false

  const canonicalAsset = floor.planImportAsset
  const hasWhiteBackground =
    canonicalAsset?.hasWhiteBackground ?? floor.planAssetHasWhiteBackground ?? false
  return canonicalAsset?.darkModeAware ?? hasWhiteBackground
}

export function getPlanBackgroundFloorId(node: Konva.Node): string | undefined {
  const value = node.getAttr(PLAN_BACKGROUND_FLOOR_ATTR)
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

/** True when the floor has an imported plan that the canvas should be drawing behind it. */
export function floorExpectsPlanBackground(floorId: string): boolean {
  const floor = useProjectStore.getState().getFloorById(floorId)
  if (!floor) return false
  const asset = floor.planImportAsset
  return Boolean(asset?.dataUrl || asset?.processedDataUrl || asset?.svgContent || floor.planAsset)
}

/**
 * True when the floor has a plan but only as stored-asset refs: its file was not found (or has not
 * been downloaded yet), so the canvas has nothing it can draw.
 */
export function isFloorPlanImageUnresolved(floorId: string): boolean {
  const floor = useProjectStore.getState().getFloorById(floorId)
  if (!floor) return false
  const asset = floor.planImportAsset
  const sources = [asset?.dataUrl, asset?.processedDataUrl, asset?.svgContent, floor.planAsset].filter(
    Boolean
  )
  return sources.length > 0 && sources.every(isProjectAssetRef)
}

/** Floors an export run printed without their plan image, per options object of that run. */
const floorsPrintedWithoutPlan = new WeakMap<object, Set<string>>()

export function recordFloorPrintedWithoutPlan(run: object, floorId: string): void {
  const floors = floorsPrintedWithoutPlan.get(run) ?? new Set<string>()
  floorsPrintedWithoutPlan.set(run, floors.add(floorId))
}

/** One warning per floor this export run had to print without its plan image. */
export function missingPlanImageDiagnostics(run: object): ExportDiagnostic[] {
  return [...(floorsPrintedWithoutPlan.get(run) ?? [])].map((floorId) => ({
    level: 'warn',
    code: 'PLAN_IMAGE_MISSING',
    canvasKind: 'sitplan',
    message: useProjectStore.getState().getFloorById(floorId)?.name ?? floorId,
    details: { floorId },
  }))
}

/**
 * True when the floor's plan background is drawn fully transparent (its own opacity, else the
 * shared ground-plan opacity, is 0). Such a plan shows nothing on paper, so the export neither
 * waits for its image nor embeds it.
 */
export function isFloorPlanBackgroundFullyTransparent(
  floorId: string,
  groundPlansOpacity: number | undefined
): boolean {
  const floor = useProjectStore.getState().getFloorById(floorId)
  if (!floor) return false
  const opacity = floor.planImageOpacity ?? groundPlansOpacity ?? 100
  return opacity <= 0
}

/** Removes this floor's plan background image nodes from an export clone. */
export function removePlanBackgroundNodesForFloor(root: Konva.Container, floorId: string): number {
  const nodes = root.find((node: Konva.Node) => getPlanBackgroundFloorId(node) === floorId)
  nodes.forEach((node) => node.destroy())
  return nodes.length
}

/** True when the stage currently draws a plan background that was loaded for this floor. */
export function stageHasPlanBackgroundForFloor(stage: Konva.Stage, floorId: string): boolean {
  return stage.findOne((node: Konva.Node) => getPlanBackgroundFloorId(node) === floorId) != null
}
