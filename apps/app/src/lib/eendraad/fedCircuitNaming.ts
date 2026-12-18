/**
 * Automatic names of circuits fed from a horizontal domotica module output. They stay out of the main-bus
 * letters (`getMainBusOrder` skips fed subtrees) and are named after the output instead: the head's circuit is
 * the output row label (A1.2), and the MCBs grouped behind a fed RCD take the next sub-labels (A1.2.1, A1.2.2).
 * Manually locked codes are left alone.
 */
import type { Circuit, Panel, ProtectionDevice } from '@/types/schema'
import { getDomoticaNumberedRows } from '@/lib/eendraad/domoticaForkLegs'
import { getDomoticaOutputBaseLabel, resolveDomoticaRowLabel } from '@/lib/eendraad/domoticaRowLabel'
import { formatDomoticaOutputLabel } from '@/lib/eendraad/labelScheme'
import { getActiveLabelScheme } from '@/lib/eendraad/labelSchemeContext'
import { renameCircuitCodeKeepingEndpoints } from '@/lib/eendraad/circuitEndpointLabels'
import { collectFedHeadCircuitIds, isFedProtection } from '@/lib/eendraad/fedChildCircuit'

function circuitsById(panel: Panel): Map<string, Circuit[]> {
  const map = new Map<string, Circuit[]>()
  const add = (circuit: Circuit) => map.set(circuit.id, [...(map.get(circuit.id) ?? []), circuit])
  panel.circuits.forEach(add)
  for (const protection of panel.protections) (protection.circuits ?? []).forEach(add)
  return map
}

function isLocked(circuits: readonly Circuit[] | undefined): boolean {
  return circuits?.some((circuit) => circuit.eendraadManualCodeLock === true) === true
}

/** Names every fed head of `panel` and the circuits behind it. Mutates in place; idempotent. */
export function applyFedCircuitNamingToPanel(panel: Panel): void {
  const heads = panel.protections.filter(isFedProtection)
  if (heads.length === 0) return
  const byId = circuitsById(panel)
  // A module in a fed child circuit can head subtrees too: name parents before what hangs under them.
  for (let pass = 0; pass < heads.length; pass += 1) {
    for (const head of heads) nameHead(panel, head, byId)
  }
}

function nameHead(panel: Panel, head: ProtectionDevice & { feedFrom: NonNullable<ProtectionDevice['feedFrom']> }, byId: Map<string, Circuit[]>): void {
  const parent = byId.get(head.feedFrom.circuitId)?.[0]
  const module = parent?.endpoints.find((endpoint) => endpoint.id === head.feedFrom.moduleEndpointId)
  if (!parent || !module) return
  const headCircuits = head.circuits ?? []
  const subtreeIds = collectFedHeadCircuitIds(panel, head)
  const grouped = panel.protections.filter(
    (protection) =>
      protection.id !== head.id &&
      (protection.circuits ?? []).length > 0 &&
      (protection.circuits ?? []).every((circuit) => subtreeIds.has(circuit.id))
  )
  const groupedIds = new Set(grouped.flatMap((protection) => (protection.circuits ?? []).map((circuit) => circuit.id)))
  const own = headCircuits.filter((circuit) => !groupedIds.has(circuit.id))

  const label = resolveDomoticaRowLabel(
    getDomoticaOutputBaseLabel(module, parent.code),
    getDomoticaNumberedRows(parent.endpoints, module.id).index(head.feedFrom.outputIndex),
    undefined
  )
  if (!isLocked(own)) {
    head.label = label
    for (const circuit of own) renameCircuitCodeKeepingEndpoints(circuit, label)
  }
  const scheme = getActiveLabelScheme()
  grouped.forEach((protection, index) => {
    if (isLocked(protection.circuits)) return
    const code = formatDomoticaOutputLabel(scheme, head.label || label, index + 1)
    protection.label = code
    for (const circuit of protection.circuits ?? []) {
      for (const same of byId.get(circuit.id) ?? [circuit]) renameCircuitCodeKeepingEndpoints(same, code)
    }
  })
}
