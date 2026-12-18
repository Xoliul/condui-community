/**
 * Copying a module (or the circuit that holds it) copies the circuits fed from its outputs: every fed head of an
 * original module gets a copy with new ids, fed from the module's copy, together with the circuits and the
 * protections behind it. `copies` maps the ids the copying code created (module endpoints; circuits when a whole
 * circuit was copied, otherwise the copy stays in the original's circuit).
 */
import type { Circuit, Panel, ProtectionDevice } from '@/types/schema'
import { getEditableProjectElectricalPanels, type ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import { walkPanels } from '@/lib/panel/panelTree'
import { collectFedHeadCircuitIds, isFedProtection } from '@/lib/eendraad/fedChildCircuit'
import { applyFedCircuitNamingToPanel } from '@/lib/eendraad/fedCircuitNaming'
import {
  cloneCircuitContent,
  remapClonedEndpointDependencies,
  wireClonedSubCircuitIds,
  type CircuitCloneIdMaps,
} from '@/lib/eendraad/cloneCircuitContent'
import { cloneValue } from '@/utils/cloneValue'

export interface FedCopies {
  endpoints: ReadonlyMap<string, string>
  circuits: ReadonlyMap<string, string>
}

/** Copies the fed subtrees of the copied modules. Returns the panels that got new heads (their grid slots are the caller's). */
export function duplicateFedSubtrees(project: ProjectWithOptionalV2Electrical, copies: FedCopies, newId: () => string): string[] {
  const created: string[] = []
  const touched = new Set<string>()
  for (const panel of walkPanels(getEditableProjectElectricalPanels(project))) {
    const heads = panel.protections.filter(isFedProtection).filter((head) => copies.endpoints.has(head.feedFrom.moduleEndpointId))
    for (const head of heads) {
      const moduleCopy = copies.endpoints.get(head.feedFrom.moduleEndpointId)!
      const circuitCopy = copies.circuits.get(head.feedFrom.circuitId) ?? head.feedFrom.circuitId
      const alreadyCopied = panel.protections.some(
        (other) =>
          isFedProtection(other) &&
          other.feedFrom.moduleEndpointId === moduleCopy &&
          other.feedFrom.outputIndex === head.feedFrom.outputIndex
      )
      if (alreadyCopied) continue
      copySubtree(panel, head, { circuitId: circuitCopy, moduleEndpointId: moduleCopy }, newId)
      touched.add(panel.id)
    }
  }
  for (const panelId of touched) {
    const panel = [...walkPanels(getEditableProjectElectricalPanels(project))].find((candidate) => candidate.id === panelId)
    if (panel) applyFedCircuitNamingToPanel(panel)
    created.push(panelId)
  }
  return created
}

function copySubtree(
  panel: Panel,
  head: ProtectionDevice & { feedFrom: NonNullable<ProtectionDevice['feedFrom']> },
  anchor: { circuitId: string; moduleEndpointId: string },
  newId: () => string
): string {
  const subtree = collectFedHeadCircuitIds(panel, head)
  const sources = new Map<string, Circuit>()
  for (const circuit of panel.circuits) sources.set(circuit.id, circuit)
  for (const protection of panel.protections) for (const circuit of protection.circuits ?? []) if (!sources.has(circuit.id)) sources.set(circuit.id, circuit)
  const maps: CircuitCloneIdMaps = { endpoint: new Map(), trunkDevice: new Map(), circuit: new Map() }
  const clones = new Map<string, Circuit>()
  for (const id of subtree) {
    const source = sources.get(id)
    if (source) clones.set(id, cloneCircuitContent(source, maps, newId(), source.code, newId, true))
  }
  for (const [id, clone] of clones) wireClonedSubCircuitIds(sources.get(id)!, clone, maps)
  remapClonedEndpointDependencies([...clones.values()].flatMap((circuit) => circuit.endpoints), maps)

  const behind = panel.protections.filter(
    (protection) =>
      protection.id !== head.id &&
      (protection.circuits ?? []).length > 0 &&
      (protection.circuits ?? []).every((circuit) => subtree.has(circuit.id))
  )
  const copyOf = (protection: ProtectionDevice): ProtectionDevice => {
    const copy = cloneValue(protection)
    copy.id = newId()
    copy.circuits = (protection.circuits ?? []).flatMap((circuit) => clones.get(circuit.id) ?? [])
    delete copy.subPanelId
    return copy
  }
  const headCopy = copyOf(head)
  headCopy.feedFrom = { ...anchor, outputIndex: head.feedFrom.outputIndex }
  panel.protections.push(...behind.map(copyOf), headCopy)
  return headCopy.id
}
