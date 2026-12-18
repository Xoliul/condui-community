import { isImmutablePanelReadInput } from '@/lib/panel/panelReadContext'
import type { ProjectV2, WireRun } from '@/types/projectV2'

const revisions = new WeakMap<ProjectV2, ProjectV2>()
let latest: { project: ProjectV2; source: ProjectV2 } | undefined

function sameExcept(left: object, right: object, excluded: string): boolean {
  const a = left as Record<string, unknown>
  const b = right as Record<string, unknown>
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every(
    (key) => key === excluded || Object.is(a[key], b[key])
  )
}

function onlyWireDisplayDiffers(left: ProjectV2, right: ProjectV2): boolean {
  const a = left.disciplines.electrical
  const b = right.disciplines.electrical
  if (!a || !b) return false
  const withoutParts = ({ project: _meta, disciplines: _disciplines, ...rest }: ProjectV2) => rest
  if (!sameExcept(withoutParts(left), withoutParts(right), '') ||
    !sameExcept(left.project, right.project, 'updatedAt') ||
    !sameExcept(left.disciplines, right.disciplines, 'electrical') ||
    !sameExcept(a, b, 'wireRuns')) return false
  const runs: readonly WireRun[] = a.wireRuns ?? []
  const others: readonly WireRun[] = b.wireRuns ?? []
  return runs.length === others.length && runs.every((run, index) =>
    run === others[index] || sameExcept(run, others[index]!, 'labels'))
}

/**
 * The project as the floor plan sees it. `WireRun.labels` only says what the one-wire diagram
 * writes along a wire, so switching a label or the core colours there keeps the previous revision
 * and the plan does not redraw. Anything else, and mutable input, is a new revision.
 */
export function getPlanRenderProjectRevision(project: ProjectV2): ProjectV2 {
  if (!isImmutablePanelReadInput(project)) return project
  const source = revisions.get(project) ??
    (latest && onlyWireDisplayDiffers(latest.project, project) ? latest.source : project)
  revisions.set(project, source)
  latest = { project, source }
  return source
}
