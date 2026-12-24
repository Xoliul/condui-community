import {
  loadLocalProjectEditorState,
  type LocalCanvasViewTransform,
  type LocalProjectEditorState,
} from '@/lib/projectStorage/localProjectEditorState'
import { visibleCanvasTypesInLayout } from '@/lib/viewport/viewportLayoutPersistence'
import { useUIStore, type UIState } from '@/stores/uiStore'
import type { CanvasType } from '@/types/ui'
import { cameraKeys, getViewportPanelUI } from './ViewportUIStore'

/** A camera nobody framed or moved is left out, so opening frames it. */
function cameraOf(ui: UIState, canvas: CanvasType, projectId?: string): LocalCanvasViewTransform | null {
  if (canvas === 'documents') return null
  const { zoom, pan } = ui[cameraKeys[canvas]]
  if (canvas === 'structure') {
    // The Structure view carries its arrangement, which belongs to one project.
    const { arrangement } = ui.structureView
    return arrangement && arrangement.projectId === projectId
      ? { zoom, pan: { ...pan }, arrangement }
      : null
  }
  return pan.x !== 0 || pan.y !== 0 ? { zoom, pan: { ...pan } } : null
}

/** The panes of the layout that is stored, each with its store while it is mounted. */
function layoutSlots() {
  const layout = useUIStore.getState().viewportLayout
  const stored = layout.focusReturnLayout
  return (stored ?? layout).panels.map(({ canvas }, index) => {
    // A maximized pane is rendered as slot 0; the other panes are not mounted.
    const mountedAs = !stored ? index : index === layout.focusedPanelIndex ? 0 : null
    return {
      canvas,
      store: mountedAs === null ? undefined : getViewportPanelUI(document, mountedAs),
    }
  })
}

/**
 * The camera per canvas type. A mounted canvas is read from its own pane: the window store only
 * follows the pane last used.
 */
export function readCanvasCameras(projectId?: string) {
  const ui = useUIStore.getState()
  const slots = layoutSlots()
  const saved = projectId ? loadLocalProjectEditorState(projectId) : null
  const cameras: NonNullable<LocalProjectEditorState['canvasViews']> = {}
  for (const canvas of Object.keys(cameraKeys) as Array<keyof typeof cameraKeys>) {
    // By what is on screen: a canvas chosen in full screen is not in the stored layout.
    const stores = ui.viewportLayout.panels.flatMap((panel, index) => {
      const store = panel.canvas === canvas ? getViewportPanelUI(document, index) : undefined
      return store ? [store] : []
    })
    const mounted = stores.map((store) => cameraOf(store.getState(), canvas, projectId)).find(Boolean)
    // A pane hidden by maximizing keeps the camera it had.
    const hidden = slots
      .map((slot, index) => (slot.canvas === canvas && !slot.store ? saved?.slotViews?.[index] : null))
      .find((view) => view?.canvas === canvas)
    let camera: LocalCanvasViewTransform | null | undefined = mounted ?? hidden
    if (!camera && !stores.length) {
      // The window may hold another pane's older Structure view; the stored one followed each change.
      camera =
        (canvas === 'structure' ? saved?.canvasViews?.structure : undefined) ??
        cameraOf(ui, canvas, projectId)
    }
    if (camera) {
      const { zoom, pan, arrangement } = camera
      cameras[canvas] = { zoom, pan, ...(arrangement ? { arrangement } : {}) }
    }
  }
  return cameras
}

/** The camera of each pane, so two panes showing the same canvas reopen where each one was. */
export function readSlotCameras(projectId: string): NonNullable<LocalProjectEditorState['slotViews']> {
  const saved = loadLocalProjectEditorState(projectId)?.slotViews
  return layoutSlots().map(({ canvas, store }, index) => {
    if (!store) return saved?.[index]?.canvas === canvas ? saved[index] : null
    const camera = cameraOf(store.getState(), canvas, projectId)
    return camera ? { canvas, ...camera } : null
  })
}

/** Save viewing-only changes without rendering the project page on each pan or zoom. */
export function subscribeToStructureViewSave(projectId: string, save: () => void): () => void {
  let pending: number | undefined
  const flush = () => {
    if (pending === undefined) return
    window.clearTimeout(pending)
    pending = undefined
    save()
  }
  const unsubscribe = useUIStore.subscribe((state, previous) => {
    if (state.structureView === previous.structureView ||
        state.isExporting ||
        state.structureView.arrangement?.projectId !== projectId) return
    window.clearTimeout(pending)
    pending = window.setTimeout(flush, 200)
  })
  return () => {
    unsubscribe()
    flush()
  }
}

/** Frame every visible canvas the project has no stored camera for, as in a new project. */
export function fitCanvasesWithoutCamera(saved: LocalProjectEditorState['canvasViews']): void {
  const ui = useUIStore.getState()
  // The structure view frames itself when it has no saved view.
  const canvases = visibleCanvasTypesInLayout(ui.viewportLayout).filter(
    (canvas) => canvas !== 'structure' && saved?.[canvas] == null
  )
  if (canvases.length > 0) ui.requestFitToView(canvases)
}
