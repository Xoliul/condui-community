import { z } from 'zod'
import { getFloorPlanDocumentUsage } from '@/lib/documents/projectDocuments'
import { detachPlanBackgroundInProject } from '@/lib/plan/floorSetupMutations'
import { isProjectDocumentAsset } from '@/lib/projectV2/documentAssets'
import { getUnusedFloorPlanAssetIds } from '@/lib/projectV2/floorPlanAssets'
import type { ProjectV2 } from '@/types/projectV2'
import { defineProjectCommand } from '../types'

/**
 * What a listed document stands for: an upload or table, a floor plan, or an imported diagram
 * source whose file is gone (an existing source file is kept).
 */
function findTarget(project: ProjectV2, documentId: string) {
  const asset = project.assets.find(({ id }) => id === documentId)
  if (asset && isProjectDocumentAsset(asset)) return { assetId: asset.id }
  const plan = getFloorPlanDocumentUsage(project.assets, project.building.floors, documentId)
  if (plan) return { plan }
  const source = project.assets.find(
    ({ id, kind }) => kind === 'import-source' && `asset:${id}` === documentId
  )
  return source ? { assetId: source.id } : null
}

/** Removes a document from the project; a floor plan also leaves the floors that show it. */
export const documentRemove = defineProjectCommand({
  id: 'document.remove',
  version: 1,
  input: z.object({ documentId: z.string().min(1) }).strict(),
  check(project, input) {
    return findTarget(project, input.documentId)
      ? { ok: true }
      : { ok: false, code: 'document_not_found', message: 'Document not found' }
  },
  apply(draft, input) {
    const target = findTarget(draft, input.documentId)!
    const ref = { kind: 'document' as const, id: input.documentId }
    if (target.plan && target.plan.floors.length > 0) {
      for (const floor of target.plan.floors) detachPlanBackgroundInProject(draft, floor.id)
    } else {
      // A plan no floor shows (replaced by another one, for instance) is only its files.
      const removed = new Set(
        target.plan
          ? getUnusedFloorPlanAssetIds(draft.assets, draft.building.floors, target.plan.planAssetId)
          : [target.assetId]
      )
      draft.assets = draft.assets.filter(({ id }) => !removed.has(id))
    }
    return { created: [], changed: [], removed: [ref] }
  },
})
