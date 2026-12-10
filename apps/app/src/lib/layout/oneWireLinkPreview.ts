import { applyCommandBatch, createDefaultCommandEnv, projectCommands } from '@/lib/commands/project'
import { CommandError, type CommandEnv } from '@/lib/commands/project/types'
import { locateLinkEntity, planOneWireLink } from '@/lib/eendraad/oneWireLinkInvocations'
import type { ProjectV2 } from '@/types/projectV2'
import { findPanelForCircuit, type EendraadPreviewChangeSet } from './eendraadPreviewModel'

/** The simulated result of a Link tool drop, with what the preview needs to find it again. */
export interface OneWireLinkPreviewChangeSet extends EendraadPreviewChangeSet {
  circuitId: string
  /** The endpoints the link moves into new positions: the dragged contact and the target. */
  linkedEndpointIds: string[]
}

/**
 * What putting `sourceId` in parallel with `targetId` would leave behind, from the very invocations the drop
 * commits (`planOneWireLink`, `applyCommandBatch`): the preview cannot disagree with the commit. Only the
 * parallel meaning has a result preview; null for any other plan or a refused link. The input is never mutated.
 */
export function simulateOneWireLinkOnProject(
  project: ProjectV2, sourceId: string, targetId: string, env: CommandEnv = createDefaultCommandEnv()
): OneWireLinkPreviewChangeSet | null {
  const plan = planOneWireLink(project, sourceId, targetId)
  if (!plan.ok || plan.meaning !== 'parallel') return null
  let next: ProjectV2
  try {
    next = applyCommandBatch(project, projectCommands.parse(plan.invocations), env).project
  } catch (error) {
    if (error instanceof CommandError) return null
    throw error
  }
  const circuitId = locateLinkEntity(next, sourceId)?.circuit?.id
  const panel = circuitId ? findPanelForCircuit(next, circuitId) : null
  if (!circuitId || !panel) return null
  return {
    project: next, circuitId, linkedEndpointIds: [sourceId, targetId],
    affectedPanelIds: [panel.id], affectedCircuitIds: [circuitId],
    createdEndpointIds: [], createdProtectionIds: [], createdTrunkDeviceIds: [], movedTrunkDeviceIds: [],
    createdSupplyTrunkDeviceIds: [], createdGroundTrunkDeviceIds: [],
  }
}
