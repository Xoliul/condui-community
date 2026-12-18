import { z } from 'zod'
import {
  movePlanPlacementsToFloorInProject,
  resolvePlanPlacement,
  updateEarthingPlacementInProject,
  updateJunctionPanelPlacementInProject,
  updatePlacementInProject,
} from '@/lib/plan/placementMutations'
import { selectProjectBuildingFloors } from '@/lib/projectV2/buildingFloors'
import { isAwaitingPlanPlacement } from '@/lib/plan/customPlacement'
import { collectPlanPlacementIdentityConflicts } from '@/lib/plan/planPlacementIdentity'
import type { ProjectV2 } from '@/types/projectV2'
import { getTelecomOutlet, moveTelecomOutlet } from '@/lib/projectV2/telecomOutlets'
import { defineProjectCommand, type CommandCheck, type EntityRef } from '../types'

const point = z.object({ x: z.number().finite(), y: z.number().finite() })

function checkPlacementsExist(project: ProjectV2, placementIds: readonly string[]): CommandCheck {
  const ambiguous = collectPlanPlacementIdentityConflicts(project)
    .find((conflict) => placementIds.includes(conflict.placementId))
  if (ambiguous) return {
    ok: false,
    code: 'ambiguous_placement',
    message: 'Repair the shared situation-plan placement before moving it',
    details: { placementId: ambiguous.placementId },
  }
  for (const placementId of placementIds) {
    const target = resolvePlanPlacement(project, placementId)
    if (!target) {
      return {
        ok: false,
        code: 'placement_not_found',
        message: 'Placement not found',
        details: { placementId },
      }
    }
  }
  return { ok: true }
}

const placementRefs = (ids: Iterable<string>): EntityRef[] =>
  [...new Set(ids)].map((id) => ({ kind: 'placement', id }))

function findLegacyGraphicElement(project: ProjectV2, id: string) {
  return selectProjectBuildingFloors(project)
    .flatMap((floor) =>
      ('floorPlan' in floor ? floor.floorPlan?.graphicElements : undefined) ?? []
    )
    .find((element) => element.id === id)
}

function findGraphicElementModel(project: ProjectV2, id: string) {
  return project.elements?.find(
    (element) =>
      element.kind.startsWith('building.graphic.') &&
      element.sourceRefs?.some((source) => source.id === id)
  )
}

/**
 * Moves and/or rotates situation-plan symbols on their floor (drag end, nudge, drag-end wall
 * snapping) as one change. Locked placements are skipped; junction panel and earthing
 * placements only take a position.
 */
export const planMovePlacements = defineProjectCommand({
  id: 'plan.movePlacements',
  version: 1,
  input: z.object({
    moves: z
      .array(
        z
          .object({
            placementId: z.string().min(1),
            pos: point.optional(),
            rotationDeg: z.number().finite().optional(),
          })
          .refine((move) => move.pos != null || move.rotationDeg != null, {
            message: 'A move needs a position or a rotation',
          })
      ),
    graphicElementMoves: z.array(
      z.object({ elementId: z.string().min(1), pos: point })
    ).default([]),
    /** Plan-only data outlets (ids from `plan.placeSymbol`'s `telecomOutlet` ref): position and/or rotation. */
    telecomOutletMoves: z.array(
      z.object({ outletId: z.string().min(1), pos: point.optional(), rotationDeg: z.number().finite().optional() })
        .refine((move) => move.pos != null || move.rotationDeg != null, { message: 'A move needs a position or a rotation' })
    ).default([]),
  }).refine((input) => input.moves.length > 0 || input.graphicElementMoves.length > 0 || input.telecomOutletMoves.length > 0, {
    message: 'A plan move needs at least one item',
  }),
  check(project, input) {
    const placementCheck = checkPlacementsExist(
      project,
      input.moves.map((move) => move.placementId)
    )
    if (!placementCheck.ok) return placementCheck
    const missingGraphic = input.graphicElementMoves.find(
      (move) => !findLegacyGraphicElement(project, move.elementId) && !findGraphicElementModel(project, move.elementId)
    )
    const missingOutlet = input.telecomOutletMoves.find((move) => !getTelecomOutlet(project, move.outletId))
    if (missingOutlet)
      return {
        ok: false,
        code: 'telecom_outlet_not_found',
        message: 'Data outlet not found',
        details: { outletId: missingOutlet.outletId },
      }
    return missingGraphic
      ? {
          ok: false,
          code: 'graphic_element_not_found',
          message: 'Plan drawing not found',
          details: { elementId: missingGraphic.elementId },
        }
      : { ok: true }
  },
  apply(draft, input) {
    const project = draft as ProjectV2
    const related: EntityRef[] = []
    const moved: string[] = []
    for (const { placementId, pos, rotationDeg } of input.moves) {
      const target = resolvePlanPlacement(project, placementId)!
      if (target.kind === 'junctionPanel' || target.kind === 'earthing') {
        if (!pos) continue
        if (target.kind === 'junctionPanel') {
          if (!updateJunctionPanelPlacementInProject(project, placementId, { pos })) continue
        } else {
          if (!updateEarthingPlacementInProject(project, placementId, { pos })) continue
        }
      } else {
        // Locked placements stay put; the result lists only what changed.
        if (target.placement.locked) continue
        const updated = updatePlacementInProject(project, placementId, {
          ...(pos ? { pos } : {}),
          ...(rotationDeg != null ? { rotationDeg } : {}),
        })
        if (!updated) continue
        if (updated?.circuitId) related.push({ kind: 'circuit', id: updated.circuitId })
      }
      moved.push(placementId)
    }
    const changed = placementRefs(moved)
    for (const { elementId, pos } of input.graphicElementMoves) {
      const legacyElement = findLegacyGraphicElement(project, elementId)
      if (legacyElement) {
        if (legacyElement.pos.x === pos.x && legacyElement.pos.y === pos.y) continue
        legacyElement.pos = pos
      } else {
        const modelElement = findGraphicElementModel(project, elementId)
        if (!modelElement || modelElement.geometry.kind !== 'rect') continue
        if (modelElement.geometry.position.x === pos.x && modelElement.geometry.position.y === pos.y) continue
        modelElement.geometry.position = pos
        const source = modelElement.properties?.v1
        if (typeof source === 'object' && source !== null && 'pos' in source) {
          ;(source as { pos: typeof pos }).pos = pos
        }
      }
      changed.push({ kind: 'graphicElement', id: elementId })
    }
    for (const { outletId, pos, rotationDeg } of input.telecomOutletMoves) {
      if (moveTelecomOutlet(project, outletId, { pos, rotationDeg })) changed.push({ kind: 'telecomOutlet', id: outletId })
    }
    return { created: [], changed, removed: [], related }
  },
})

/**
 * Moves situation-plan symbols to another floor, optionally to new positions. Manual wires
 * travel along when both ends move; wires left with one moved end are removed.
 */
export const planMoveToFloor = defineProjectCommand({
  id: 'plan.moveToFloor',
  version: 1,
  input: z.object({
    floorId: z.string().min(1),
    moves: z.array(z.object({ placementId: z.string().min(1), pos: point.optional() })).min(1),
  }),
  check(project, input) {
    if (!selectProjectBuildingFloors(project).some((floor) => floor.id === input.floorId)) {
      return { ok: false, code: 'floor_not_found', message: 'Floor not found' }
    }
    return checkPlacementsExist(
      project,
      input.moves.map((move) => move.placementId)
    )
  },
  apply(draft, input) {
    const changedIds = input.moves
      .filter(({ placementId, pos }) => {
        const target = resolvePlanPlacement(draft as ProjectV2, placementId)!
        return (
          target.placement.floorId !== input.floorId ||
          (pos &&
            (target.placement.pos.x !== pos.x ||
              target.placement.pos.y !== pos.y ||
              (target.kind === 'standard' && isAwaitingPlanPlacement(target.placement))))
        )
      })
      .map((move) => move.placementId)
    if (changedIds.length === 0) return { created: [], changed: [], removed: [] }
    const moved = movePlanPlacementsToFloorInProject(
      draft as ProjectV2,
      input.moves.map((move) => ({ id: move.placementId, pos: move.pos })),
      input.floorId
    )
    if (!moved) throw new Error('Placements could not be moved to the floor')
    return {
      created: [],
      changed: placementRefs(changedIds),
      removed: [],
    }
  },
})
