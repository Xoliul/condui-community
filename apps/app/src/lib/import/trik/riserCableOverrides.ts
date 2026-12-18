import type { Circuit } from '@/types/schema'
import type { TrikRiserCable } from '@/lib/import/trik/shared'
import { planTrikCableForColours } from '@/lib/import/trik/trikCoreColours'
import type { TrikColourJob } from '@/lib/import/trik/trikColourJobs'

/**
 * A riser Leiding with its own cable attributes becomes the riser's cable section, stored the way an
 * edit of a riser's cable is (`sectionWireOverrides` with `riserStem`). Attributes it leaves out
 * stay those of the circuit's cable; a riser without any shares the trunk cable and gets no entry.
 * The riser leaves the protection, or the topmost trunk device when the shared trunk has one.
 * Returns the colour jobs of the risers whose Leiding lists conductor colours.
 */
export function applyTrikRiserCables(
  circuit: Circuit,
  protectionId: string,
  cables: Readonly<Record<number, TrikRiserCable>>,
  trikCableKind: (kind: string | undefined) => Pick<Circuit['cable'], 'kind' | 'customKind'>,
): TrikColourJob[] {
  const topDevice = [...(circuit.trunkDevices ?? [])].sort((a, b) => (b.trunkPosition ?? 0) - (a.trunkPosition ?? 0))[0]
  const jobs: TrikColourJob[] = []
  const overrides = Object.entries(cables).map(([stem, own]): NonNullable<Circuit['sectionWireOverrides']>[number] => {
    let cable: Circuit['cable'] = {
      ...circuit.cable,
      ...(own.kind ? trikCableKind(own.kind) : {}),
      ...(own.conductors !== undefined ? { conductors: own.conductors } : {}),
      ...(own.sectionMm2 !== undefined ? { sectionMm2: own.sectionMm2 } : {}),
      ...(own.hasPe !== undefined ? { hasPE: own.hasPe } : {}),
    }
    if (own.cores) {
      const plan = planTrikCableForColours(cable, own, own.cores)
      cable = plan.cable
      jobs.push({
        circuitId: circuit.id, protectionId, target: { kind: 'riser', stem: Number(stem) }, cores: own.cores,
        notices: plan.notices,
      })
    }
    return {
      ...(topDevice
        ? { fromElementType: 'endpoint' as const, fromElementId: topDevice.id }
        : { fromElementType: 'protection' as const, fromElementId: protectionId }),
      domain: 'AC',
      riserStem: Number(stem),
      cable,
      ...(own.cores ? { showConductorColours: true } : {}),
      ...(own.inTube !== undefined ? { inTube: own.inTube } : {}),
    }
  })
  if (overrides.length > 0) circuit.sectionWireOverrides = [...(circuit.sectionWireOverrides ?? []), ...overrides]
  return jobs
}
