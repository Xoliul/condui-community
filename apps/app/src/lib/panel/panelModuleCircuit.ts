import type { Circuit, Panel, PanelGridModuleRef, ProtectionDevice } from '@/types/schema'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'

export function getCircuitIdFromModuleRef(
  ref: PanelGridModuleRef,
  panel: Panel,
  project: ProjectWithOptionalV2Electrical | null
): string | null {
  if (!project) return null
  if (ref.kind === 'protection') {
    const find = (owner: Panel): ProtectionDevice | undefined =>
      owner.protections.find((protection) => protection.id === ref.id) ??
      owner.subPanels.map(find).find(Boolean)
    return find(panel)?.circuits?.[0]?.id ?? null
  }
  if (ref.kind === 'trunkDevice' && ref.scope === 'circuit' && ref.circuitId) return ref.circuitId
  if (ref.kind === 'domotica') return ref.circuitId
  return null
}

/**
 * A circuit can only sit behind a circuit of the same board: `subCircuitIds` is resolved per
 * board, and the board's own PANEL pseudo-circuit can never be nested.
 */
export function canNestCircuitBehind(
  panels: readonly Panel[],
  parentCircuitId: string,
  childCircuitId: string
): boolean {
  return panels.some((panel) => {
    const circuits = [
      ...panel.circuits,
      ...panel.protections.flatMap((protection) => protection.circuits ?? []),
    ]
    return circuits.some((circuit) => circuit.id === parentCircuitId)
      ? circuits.some((circuit) => circuit.id === childCircuitId && circuit.code !== 'PANEL')
      : canNestCircuitBehind(panel.subPanels, parentCircuitId, childCircuitId)
  })
}

/** A circuit that only connects its protection to whatever follows: it holds nothing itself. */
export function isBareCarrierCircuit(circuit: Circuit): boolean {
  return (
    !circuit.endpoints.length &&
    !circuit.trunkDevices?.length &&
    !circuit.branches?.some(
      (branch) => branch.endpointIds.length > 0 || (branch.branchDevices?.length ?? 0) > 0
    ) &&
    !circuit.dcBusSource &&
    !circuit.supplySource
  )
}

/** Takes a removed carrier out of every `subCircuitIds` list; what it fed takes its place. */
export function spliceOutCircuit(panels: readonly Panel[], removed: Circuit): void {
  for (const panel of panels) {
    for (const circuit of [
      ...panel.circuits,
      ...panel.protections.flatMap((protection) => protection.circuits ?? []),
    ]) {
      if (!circuit.subCircuitIds?.includes(removed.id)) continue
      const next = circuit.subCircuitIds.flatMap((id) =>
        id === removed.id ? (removed.subCircuitIds ?? []) : [id]
      )
      circuit.subCircuitIds = next.length ? next : undefined
    }
    spliceOutCircuit(panel.subPanels, removed)
  }
}
