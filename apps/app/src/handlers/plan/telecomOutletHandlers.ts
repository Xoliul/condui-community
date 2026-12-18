import { runProjectCommand } from '@/stores/liveProjectCommandSession'
import { useProjectStore } from '@/stores/projectStore'
import { useUIStore } from '@/stores/uiStore'
import { suggestTelecomOutletRotation } from '@/lib/plan/telecomOutletGeometry'
import { queryTelecomOutlets } from '@/lib/projectV2/telecomOutlets'
import { selectProjectFloorPlan } from '@/lib/projectV2/buildingFloors'
import type { TelecomOutletMedium, TelecomOutletSymbolId } from '@/lib/projectV2/telecomOutletConstants'
import type { Point } from '@/types/ui'

/** Plan-only data outlets: the UI adapter between canvas gestures and the project commands. */

/** Places an outlet facing the nearest wall. Returns its id, or null when the command refused. */
export function placeTelecomOutlet(params: {
  symbolId: TelecomOutletSymbolId
  floorId: string
  pos: Point
  baseSymbolSizePx: number
  source?: string
}): string | null {
  const project = useProjectStore.getState().currentProject
  const walls = project ? (selectProjectFloorPlan(project, params.floorId)?.walls ?? []) : []
  const rotationDeg = suggestTelecomOutletRotation(params.pos, walls, params.baseSymbolSizePx)
  const outcome = runProjectCommand(
    'plan.placeSymbol',
    {
      symbolId: params.symbolId,
      floorId: params.floorId,
      pos: params.pos,
      ...(rotationDeg != null ? { rotationDeg } : {}),
    },
    { source: params.source ?? 'plan-library-drop' }
  )
  return outcome?.results[0]?.select?.find((ref) => ref.kind === 'telecomOutlet')?.id ?? null
}

/** Commits a finished drag: the snapped position plus the wall-facing rotation, as one undo step. */
export function moveTelecomOutlets(params: {
  floorId: string
  moves: ReadonlyArray<{ outletId: string; pos: Point }>
  baseSymbolSizePx: number
}): void {
  const project = useProjectStore.getState().currentProject
  if (!project || params.moves.length === 0) return
  const walls = selectProjectFloorPlan(project, params.floorId)?.walls ?? []
  const outlets = new Map(queryTelecomOutlets(project, params.floorId).map((outlet) => [outlet.id, outlet]))
  runProjectCommand(
    'plan.movePlacements',
    {
      moves: [],
      telecomOutletMoves: params.moves.map(({ outletId, pos }) => {
        const rotationDeg = suggestTelecomOutletRotation(
          pos,
          walls,
          params.baseSymbolSizePx,
          outlets.get(outletId)?.count
        )
        return { outletId, pos, ...(rotationDeg != null ? { rotationDeg } : {}) }
      }),
    },
    { label: 'move data outlets' }
  )
}

/** R: turns the outlets a quarter turn clockwise. */
export function rotateTelecomOutlets(ids: readonly string[]): void {
  const project = useProjectStore.getState().currentProject
  if (!project || ids.length === 0) return
  const wanted = new Set(ids)
  const telecomOutletMoves = queryTelecomOutlets(project)
    .filter((outlet) => wanted.has(outlet.id))
    .map((outlet) => ({ outletId: outlet.id, rotationDeg: (Math.round(outlet.rotationDeg / 90) * 90 + 90) % 360 }))
  if (telecomOutletMoves.length === 0) return
  runProjectCommand('plan.movePlacements', { moves: [], telecomOutletMoves }, { label: 'rotate data outlets' })
}

/** Duplicates the outlets; returns the ids of the copies. */
export function duplicateTelecomOutlets(ids: readonly string[]): string[] {
  if (ids.length === 0) return []
  const outcome = runProjectCommand(
    'plan.duplicate',
    { items: [], telecomOutletIds: [...ids], activeFloorId: null },
    { label: 'duplicate data outlets' }
  )
  return (outcome?.results[0]?.select ?? []).filter((ref) => ref.kind === 'telecomOutlet').map((ref) => ref.id)
}

export function deleteTelecomOutlets(ids: readonly string[]): boolean {
  if (ids.length === 0) return false
  return (
    runProjectCommand(
      'entities.delete',
      { refs: ids.map((id) => ({ kind: 'telecomOutlet' as const, id })) },
      { label: 'delete data outlets' }
    ) != null
  )
}

export function editTelecomOutlets(
  ids: readonly string[],
  set: { medium?: TelecomOutletMedium; customText?: string | null; count?: number; label?: string | null; rotationDeg?: number }
): void {
  if (ids.length === 0) return
  runProjectCommand(
    'properties.edit',
    { edits: [{ kind: 'telecomOutlet', ids: [...ids], set }] },
    { source: 'properties', label: 'edit data outlet' }
  )
}

export interface TelecomOutletPointerModifiers {
  /** Shift: add to the selection. */
  add?: boolean
  /** Alt, Ctrl or Cmd: remove from the selection. */
  remove?: boolean
}

/** Selection by click, with the same modifiers as the other plan items. */
export function selectTelecomOutletFromPointer(id: string, modifiers: TelecomOutletPointerModifiers = {}): void {
  const ui = useUIStore.getState()
  const current = ui.selection.type === 'telecomOutlet' ? ui.selection.ids : []
  if (modifiers.add) {
    ui.setSelection({ type: 'telecomOutlet', ids: current.includes(id) ? current : [...current, id] })
  } else if (modifiers.remove) {
    const ids = current.filter((other) => other !== id)
    if (ids.length === current.length) return
    if (ids.length === 0) ui.clearSelection()
    else ui.setSelection({ type: 'telecomOutlet', ids })
  } else {
    ui.setSelection({ type: 'telecomOutlet', ids: [id] })
  }
}

/**
 * Commits a finished drag of one outlet. When it is part of a selection of several outlets, the
 * others move by the same offset.
 */
export function commitTelecomOutletDrag(params: {
  floorId: string
  outletId: string
  pos: Point
  baseSymbolSizePx: number
}): void {
  const project = useProjectStore.getState().currentProject
  if (!project) return
  const outlets = queryTelecomOutlets(project, params.floorId)
  const dragged = outlets.find((outlet) => outlet.id === params.outletId)
  if (!dragged) return
  const selection = useUIStore.getState().selection
  const selected = new Set(selection.type === 'telecomOutlet' ? selection.ids : [])
  const dx = params.pos.x - dragged.pos.x
  const dy = params.pos.y - dragged.pos.y
  const moves = selected.has(params.outletId)
    ? outlets
        .filter((outlet) => selected.has(outlet.id))
        .map((outlet) => ({
          outletId: outlet.id,
          pos: outlet.id === params.outletId ? params.pos : { x: outlet.pos.x + dx, y: outlet.pos.y + dy },
        }))
    : [{ outletId: params.outletId, pos: params.pos }]
  moveTelecomOutlets({ floorId: params.floorId, moves, baseSymbolSizePx: params.baseSymbolSizePx })
}
