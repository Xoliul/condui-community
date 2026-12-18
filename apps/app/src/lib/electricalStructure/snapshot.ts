import { current, isDraft } from 'immer'
import { isImmutablePanelReadInput } from '@/lib/panel/panelReadContext'
import type { ProjectV2 } from '@/types/projectV2'
import { buildElectricalStructureSnapshot } from './builder'
import type { ElectricalStructureSnapshot } from './types'

const snapshots = new WeakMap<ProjectV2, ElectricalStructureSnapshot>()

/**
 * The electrical structure of a project, for reading. One wire edit asks for it several times
 * (checks, the edit itself, the panel), so a frozen revision is projected once and shared: never
 * modify the result. Inside a command the draft is read as plain data, because walking the whole
 * project through Immer proxies is about four times slower; an untouched draft is its base revision.
 */
export function readElectricalStructureSnapshot(project: ProjectV2): ElectricalStructureSnapshot {
  const plain = isDraft(project) ? current(project) : project
  const cached = snapshots.get(plain)
  if (cached) return cached
  const snapshot = buildElectricalStructureSnapshot(plain)
  if (isImmutablePanelReadInput(plain)) snapshots.set(plain, snapshot)
  return snapshot
}
