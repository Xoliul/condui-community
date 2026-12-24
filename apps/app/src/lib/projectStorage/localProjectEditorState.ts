import type { CanvasType, PanelCanvasMode, Point, StructureArrangement, ViewportLayout } from '@/types/ui'
import { getAvailableCanvasTypes } from '@/lib/viewport/availableCanvasTypes'

export interface LocalCanvasViewTransform {
  zoom: number
  pan: Point
  /** Structure view only. */
  arrangement?: StructureArrangement
}

/** The camera of one viewport pane; panes showing the same canvas move independently. */
export type LocalSlotCamera = LocalCanvasViewTransform & { canvas: CanvasType }

export interface LocalProjectEditorState {
  activeFloorId?: string | null
  activePanelId?: string | null
  panelCanvasMode?: PanelCanvasMode
  planFloorOverlayVisibleByBaseFloorId?: Record<string, string[]>
  /** Per-project editor viewport (see `Project.project.lastViewportLayout`). */
  viewportLayout?: ViewportLayout
  /** Per-project canvas cameras, restored after iOS/Safari reconstructs an evicted tab. */
  canvasViews?: Partial<Record<CanvasType, LocalCanvasViewTransform>>
  /** Indexed like `viewportLayout.panels`; `canvasViews` serves state saved without it. */
  slotViews?: Array<LocalSlotCamera | null>
}

function sanitizeArrangement(value: unknown): StructureArrangement | undefined {
  if (!value || typeof value !== 'object') return undefined
  const { projectId, direction, graphScope, foldedBoards, framedScope } = value as Record<string, unknown>
  if (typeof projectId !== 'string') return undefined
  return {
    projectId,
    ...(direction === 'left-to-right' || direction === 'top-to-bottom' ? { direction } : {}),
    ...(graphScope === 'panel' || graphScope === 'installation' ? { graphScope } : {}),
    ...(Array.isArray(foldedBoards) && foldedBoards.every((id) => typeof id === 'string')
      ? { foldedBoards }
      : {}),
    ...(typeof framedScope === 'string' ? { framedScope } : {}),
  }
}

export function sanitizeLocalCanvasViews(
  value: unknown
): LocalProjectEditorState['canvasViews'] | undefined {
  if (!value || typeof value !== 'object') return undefined
  const source = value as Partial<Record<CanvasType, unknown>>
  const result: Partial<Record<CanvasType, LocalCanvasViewTransform>> = {}

  for (const canvas of getAvailableCanvasTypes()) {
    const candidate = source[canvas]
    if (!candidate || typeof candidate !== 'object') continue
    const view = candidate as {
      zoom?: unknown
      pan?: { x?: unknown; y?: unknown }
      arrangement?: unknown
    }
    if (
      typeof view.zoom !== 'number' ||
      !Number.isFinite(view.zoom) ||
      view.zoom <= 0 ||
      typeof view.pan?.x !== 'number' ||
      !Number.isFinite(view.pan.x) ||
      typeof view.pan?.y !== 'number' ||
      !Number.isFinite(view.pan.y)
    ) {
      continue
    }
    const arrangement = canvas === 'structure' ? sanitizeArrangement(view.arrangement) : undefined
    result[canvas] = {
      zoom: view.zoom,
      pan: { x: view.pan.x, y: view.pan.y },
      ...(arrangement ? { arrangement } : {}),
    }
  }

  return Object.keys(result).length > 0 ? result : undefined
}

function sanitizeSlotViews(value: unknown): LocalProjectEditorState['slotViews'] {
  if (!Array.isArray(value)) return undefined
  return value.map((slot: Partial<LocalSlotCamera> | null) => {
    const canvas = slot?.canvas
    const view = canvas ? sanitizeLocalCanvasViews({ [canvas]: slot })?.[canvas] : undefined
    return canvas && view ? { canvas, ...view } : null
  })
}

function storageKey(projectId: string): string {
  return `eendra-project-editor-state:${projectId}`
}

function canUseLocalStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}

export function loadLocalProjectEditorState(projectId: string): LocalProjectEditorState | null {
  if (!canUseLocalStorage()) return null
  try {
    const raw = window.localStorage.getItem(storageKey(projectId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as LocalProjectEditorState | null
    return parsed && typeof parsed === 'object'
      ? {
          ...parsed,
          canvasViews: sanitizeLocalCanvasViews(parsed.canvasViews),
          slotViews: sanitizeSlotViews(parsed.slotViews),
        }
      : null
  } catch {
    return null
  }
}

export function saveLocalProjectEditorState(
  projectId: string,
  state: LocalProjectEditorState
): void {
  if (!canUseLocalStorage()) return
  try {
    window.localStorage.setItem(storageKey(projectId), JSON.stringify(state))
  } catch {
    // Ignore local persistence failures; editor behavior should still work.
  }
}
