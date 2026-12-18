import { z } from 'zod'
import { canDuplicatePlanItems, duplicatePlanItemsInProject } from '@/lib/plan/planDuplicateCore'
import { PROJECT_V2_TELECOM_OUTLET_SCHEMA_VERSION, type ProjectV2 } from '@/types/projectV2'
import { raiseSchemaVersion } from '@/lib/projectV2/projectSchemaVersion'
import { duplicateTelecomOutlets, getTelecomOutlet } from '@/lib/projectV2/telecomOutlets'
import { defineProjectCommand, type EntityRef } from '../types'

const point = z.object({ x: z.number().finite(), y: z.number().finite() })

/**
 * Duplicates situation-plan symbols: multiplier symbols (lights and similar) get extra
 * placements; others get a new one-wire endpoint, or a duplicated branch for several
 * endpoints of one circuit, with a placement each. Plan-only data outlets (`telecomOutletIds`) get a
 * copy at a small offset. Selects the copies.
 */
export const planDuplicate = defineProjectCommand({
  id: 'plan.duplicate',
  version: 1,
  input: z.object({
    items: z
      .array(z.object({ endpointId: z.string().min(1), placementId: z.string().min(1).optional() }))
      .default([]),
    /** Plan-only data outlets to copy; each copy sits at an offset of the original (default 30, 30). */
    telecomOutletIds: z.array(z.string().min(1)).default([]),
    telecomOutletOffset: point.optional(),
    activeFloorId: z.string().min(1).nullable(),
    fallbackPosition: point.optional(),
    viewportCenter: point.nullable().optional(),
    symbolBaseSizePx: z.number().positive().optional(),
  }).refine((input) => input.items.length > 0 || input.telecomOutletIds.length > 0, {
    message: 'Duplicate needs at least one item',
  }),
  check(project, input) {
    if (input.telecomOutletIds.some((id) => !getTelecomOutlet(project, id)))
      return { ok: false, code: 'telecom_outlet_not_found', message: 'Data outlet not found' }
    return input.items.length === 0 || canDuplicatePlanItems(project, input.items)
      ? { ok: true }
      : {
          ok: false,
          code: 'cannot_duplicate',
          message: 'These symbols cannot be duplicated together',
        }
  },
  apply(draft, input, env) {
    const outcome = input.items.length
      ? duplicatePlanItemsInProject(draft as ProjectV2, input.items, {
          activeFloorId: input.activeFloorId,
          fallbackPosition: input.fallbackPosition ?? { x: 0, y: 0 },
          viewportCenter: input.viewportCenter,
          symbolBaseSizePx: input.symbolBaseSizePx,
        })
      : null
    if (input.items.length && !outcome) throw new Error('Nothing could be duplicated')
    const refs: EntityRef[] = outcome ? outcome.ids.map((id) => ({ kind: outcome.type, id })) : []
    for (const id of duplicateTelecomOutlets(draft as ProjectV2, input.telecomOutletIds, input.telecomOutletOffset ?? { x: 30, y: 30 }, env.newId))
      refs.push({ kind: 'telecomOutlet', id })
    if (input.telecomOutletIds.length) raiseSchemaVersion(draft as ProjectV2, PROJECT_V2_TELECOM_OUTLET_SCHEMA_VERSION)
    return { created: refs, changed: [], removed: [], select: refs }
  },
})
