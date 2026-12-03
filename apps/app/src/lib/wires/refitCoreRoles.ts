import type { CableSpec } from '@/types/schema'
import type { WireRun } from '@/types/projectV2'
import { deriveSeedConductors } from '@/lib/projectV2/wireRunSeed'
import { reconcileConductors, withConductorIds } from './conductorIdentity'
import { isControlCable } from './controlCableCores'

/**
 * A control cable whose cores were given roles changed its cable: the cores keep their role and id
 * by position (number 3 stays number 3), new positions are open control cores. A change to a cable
 * without free cores drops the roles and derives the cores again. Authored cores of any other cable
 * are left exactly as they are.
 */
export function refitAuthoredCores(run: WireRun, previousKind: CableSpec['kind']): void {
  if (!run.conductorsOverridden || !isControlCable(previousKind)) return
  if (!isControlCable(run.cable.kind)) {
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
    }
  }))
}
