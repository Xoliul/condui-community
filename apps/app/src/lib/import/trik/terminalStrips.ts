import type { ProjectV2 } from '@/types/projectV2'
import { getEditableProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getTerminalStripCreationProps, getTerminalStripTrunkCreationProps } from '@/lib/terminalStrip/labels'

type ClampCircuit = ReturnType<typeof collectCircuits>[number]

/**
 * A clamp's explicit number (`Tekst`) may repeat inside a circuit but not across circuits. The first
 * circuit in walk order keeps a number; the same strip and number in a later circuit is cleared so
 * it is numbered automatically below.
 */
function releaseConflictingExplicitPins(circuits: ClampCircuit[]): void {
  const ownerByTerminal = new Map<string, string>()
  const keeps = (circuitId: string, strip: string | undefined, pin: number | undefined): boolean => {
    if (pin == null) return true
    const key = `${(strip ?? '1').toUpperCase()}-${pin}`
    const owner = ownerByTerminal.get(key)
    if (owner == null) ownerByTerminal.set(key, circuitId)
    return owner == null || owner === circuitId
  }
  for (const circuit of circuits) {
    for (const endpoint of circuit.endpoints) {
      if (endpoint.symbol !== 'terminal_strip' || keeps(circuit.id, endpoint.junctionIdentity, endpoint.terminalStripPin)) continue
      endpoint.terminalStripPin = undefined
    }
    for (const device of circuit.trunkDevices ?? []) {
      if (device.type !== 'terminal_strip' || keeps(circuit.id, device.junctionIdentity, device.terminalStripPin)) continue
      device.terminalStripPin = undefined
      device.terminalStripOutgoingPin = undefined
      device.label = ''
    }
  }
}

/**
 * TRiK connection clamps (Aansluitklem) import as terminal-strip occurrences on strip X1.
 * Give them the identity and pin a canvas drop would: occurrences in one circuit share a
 * pin, and each further circuit takes the next free pin on the strip. A clamp whose `Tekst` names
 * a terminal keeps that number (see `trikTerminalNumber.ts`) and automatic numbering skips it.
 */
export function assignTrikTerminalStripPins(project: ProjectV2): void {
  const circuits = [...walkPanels(getEditableProjectElectricalPanels(project))].flatMap(collectCircuits)
  releaseConflictingExplicitPins(circuits)
  for (const circuit of circuits) {
    for (const endpoint of circuit.endpoints) {
      if (endpoint.symbol !== 'terminal_strip' || endpoint.terminalStripPin != null) continue
      const { junctionIdentity, terminalStripPin } = getTerminalStripCreationProps(project, endpoint.junctionIdentity ?? '1', circuit.id)
      endpoint.junctionIdentity = junctionIdentity
      endpoint.terminalStripPin = terminalStripPin
    }
    // A clamp on the shared trunk is a trunk device: same identity, pin and label as a canvas drop.
    for (const device of circuit.trunkDevices ?? []) {
      if (device.type !== 'terminal_strip' || device.terminalStripPin != null) continue
      Object.assign(device, getTerminalStripTrunkCreationProps(project, device.junctionIdentity ?? '1', circuit.id))
    }
  }
}
