/**
 * Where the colours of a TRiK circuit's Leidingen go: the cable straight off the breaker (the circuit
 * cable), a riser's cable, and the cable into a symbol further along the circuit. The mapper builds the
 * cables; these helpers plan their core counts from the colour lists and record a job per wire that
 * `trikColourJobs.ts` applies once the project is a V2 project.
 */
import type { CableSpec, Circuit, Endpoint, ProtectionDevice } from '@/types/schema'
import type { TrikCircuit, TrikNode } from '@/lib/import/trik/shared'
import { planTrikCableForColours, type PlannedTrikCable } from '@/lib/import/trik/trikCoreColours'
import type { TrikColourJob } from '@/lib/import/trik/trikColourJobs'

type CableKind = (kind: string | undefined) => Pick<CableSpec, 'kind' | 'customKind'>

/** The cable of a circuit's first Leiding, with its colours planned in when it lists any. */
export function trikStemCable(
  source: Pick<TrikCircuit, 'cableKind' | 'cableSectionMm2' | 'cableConductors' | 'cableHasPe' | 'cableCores'>,
  trikCableKind: CableKind,
): { cable: CableSpec; colours?: PlannedTrikCable } {
  const cable: CableSpec = {
    ...trikCableKind(source.cableKind),
    conductors: source.cableConductors ?? 3,
    sectionMm2: source.cableSectionMm2 ?? 2.5,
    hasPE: source.cableHasPe ?? true,
  }
  if (!source.cableCores) return { cable }
  const colours = planTrikCableForColours(cable, { conductors: source.cableConductors, hasPe: source.cableHasPe }, source.cableCores)
  return { cable: colours.cable, colours }
}

/** Colour jobs of the Leidingen that carry the wire into symbols (`TrikNode.leidingCable`); the symbols one Leiding feeds share one job. */
export function trikEndpointColourJobs(
  nodes: readonly TrikNode[],
  endpointIdByNodeId: ReadonlyMap<string, string>,
  remapEndpointId: (id: string) => string,
  endpoints: readonly Pick<Endpoint, 'id'>[],
  trikCableKind: CableKind,
): Array<Omit<TrikColourJob, 'circuitId' | 'protectionId'>> {
  const fed = new Map<NonNullable<TrikNode['leidingCable']>, string[]>()
  for (const node of nodes) {
    if (!node.leidingCable) continue
    const mapped = endpointIdByNodeId.get(node.id)
    const id = mapped ? remapEndpointId(mapped) : undefined
    const ids = fed.get(node.leidingCable) ?? []
    if (id && endpoints.some((candidate) => candidate.id === id) && !ids.includes(id)) ids.push(id)
    fed.set(node.leidingCable, ids)
  }
  return [...fed].map(([own, endpointIds]) => {
    const plan = planTrikCableForColours({
      ...trikCableKind(own.kind),
      conductors: own.conductors ?? 3,
      sectionMm2: own.sectionMm2 ?? 2.5,
      hasPE: own.hasPe ?? true,
    }, own, own.cores)
    return {
      target: endpointIds.length > 0 ? { kind: 'endpoint' as const, endpointIds } : { kind: 'missing' as const },
      cores: own.cores,
      notices: plan.notices,
      cable: plan.cable,
      ...(own.inTube !== undefined ? { inTube: own.inTube } : {}),
    }
  })
}

/** Every colour job of one imported circuit. Colours of risers the import does not keep as risers are reported as missing. */
export function trikCircuitColourJobs({ circuit, protection, source, stemColours, endpointJobs = [], riserJobs }: {
  circuit: Circuit
  protection: ProtectionDevice
  source: TrikCircuit
  stemColours?: PlannedTrikCable
  endpointJobs?: ReadonlyArray<Omit<TrikColourJob, 'circuitId' | 'protectionId'>>
  riserJobs?: TrikColourJob[]
}): TrikColourJob[] {
  const ids = { circuitId: circuit.id, protectionId: protection.id }
  return [
    ...(source.cableCores && stemColours
      ? [{ ...ids, target: { kind: 'stem' as const }, cores: source.cableCores, notices: stemColours.notices }]
      : []),
    ...(riserJobs ?? Object.values(source.riserCables ?? {}).flatMap((own) => own.cores
      ? [{ ...ids, target: { kind: 'missing' as const }, cores: own.cores, notices: [] }]
      : [])),
    ...endpointJobs.map((job) => ({ ...job, ...ids })),
  ]
}
