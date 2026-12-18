import type { CableSpec } from '@/types/schema'
import type { WireRun } from '@/types/projectV2'
import { deriveSeedConductors } from '@/lib/projectV2/wireRunSeed'
import { reconcileConductors, withConductorIds } from './conductorIdentity'
import { hasOpenCores } from './controlCableCores'

/**
 * A control cable whose cores were given roles changed its cable: the cores keep their role and id
 * by position (number 3 stays number 3), new positions are open control cores. A change to a cable
 * without free cores drops the roles and derives the cores again. Authored cores of any other cable
 * keep their roles too; only a change of the number of cores adds spare cores or drops the last ones.
 */
export function refitAuthoredCores(run: WireRun, previousCable: CableSpec): void {
  if (!run.conductorsOverridden) return
  if (!hasOpenCores(previousCable)) {
    if (previousCable.conductors !== run.cable.conductors || !!previousCable.hasPE !== !!run.cable.hasPE)
      resizeAuthoredCores(run)
    return
  }
  if (!hasOpenCores(run.cable)) {
    delete run.conductorsOverridden
    run.conductors = reconcileConductors(run.conductors, deriveSeedConductors(run.cable))
    return
  }
  const previous = run.conductors
  run.conductors = withConductorIds(run.id, deriveSeedConductors(run.cable).map((seed, index) => {
    const authored = previous[index]
    // The protective earth core is the cable's own; it neither takes nor gives a role.
    if (!authored || (seed.function === 'PE') !== (authored.function === 'PE')) return seed
    if (seed.function === 'PE') return { ...seed, id: authored.id }
    return {
      ...seed,
      id: authored.id,
      function: authored.function,
      ...(authored.assignment ? { assignment: authored.assignment } : {}),
      ...(authored.colourCode ? { colourCode: authored.colourCode } : {}),
      ...(authored.marking && authored.marking !== String(index + 1) ? { marking: authored.marking } : {}),
    }
  }))
}

function resizeAuthoredCores(run: WireRun): void {
  const active = run.conductors.filter((conductor) => conductor.function !== 'PE')
  const earth = run.conductors.find((conductor) => conductor.function === 'PE')
  run.conductors = withConductorIds(run.id, deriveSeedConductors(run.cable).map((seed) =>
    seed.function === 'PE' ? earth ?? seed : active.shift() ?? { function: 'spare' as const }))
}
