import type { Circuit, Endpoint, Panel } from '@/types/schema'
import { getFedProtections } from '@/lib/eendraad/fedChildCircuit'
import { normalizeChannel, normalizeGroups } from './controlAddress'

/**
 * Addressing of a module output that feeds a circuit of its own (a protection dropped on a horizontal module
 * output). The channel and groups belong to the output and are stored on the module, in
 * `domoticaProps.endpointOutputWires[outputIndex]`; the whole fed circuit is the one addressed load. The
 * loads inside it carry no output addressing of their own. An output without a fed circuit keeps the
 * addressing of its loads (`domoticaChildProps`).
 */
export interface FedOutputAddressing {
  moduleEndpointId: string
  outputIndex: number
  /** The head protection that carries `feedFrom`. */
  protectionId: string
  /** What the output switches, named after the output (A1.2). */
  label: string
  /** The circuit the head owns first; stands in for the output's load in tables. */
  circuit: Circuit
  channel: string | undefined
  groups: string[]
  /** The output is a bus string: its devices own the addresses, not the output. */
  bus: boolean
}

/** The stored addressing of one module output (empty when none). */
export function getOutputAddressing(module: Endpoint | undefined, outputIndex: number): { channel: string | undefined; groups: string[] } {
  const wire = module?.domoticaProps?.endpointOutputWires?.[outputIndex]
  return { channel: normalizeChannel(wire?.channel), groups: normalizeGroups(wire?.groups) }
}

/**
 * Every fed output of the project with its addressing, in panel order. `modules` resolves the module
 * endpoints (the caller usually has them indexed already).
 */
export function getFedOutputAddressings(panels: readonly Panel[], modules: ReadonlyMap<string, Endpoint>): FedOutputAddressing[] {
  const outputs: FedOutputAddressing[] = []
  for (const { protection } of getFedProtections(panels)) {
    const anchor = protection.feedFrom
    const module = modules.get(anchor.moduleEndpointId)
    const circuit = protection.circuits?.[0]
    if (!module || !circuit) continue
    const address = getOutputAddressing(module, anchor.outputIndex)
    outputs.push({
      moduleEndpointId: module.id,
      outputIndex: anchor.outputIndex,
      protectionId: protection.id,
      label: protection.label.trim() || circuit.code.trim(),
      circuit,
      channel: address.channel,
      groups: address.groups,
      bus: module.domoticaProps?.endpointOutputWires?.[anchor.outputIndex]?.connectionType === 'bus',
    })
  }
  return outputs
}

/** Stable identity of a fed output as a connection of its module. */
export function fedOutputConnectionId(moduleEndpointId: string, outputIndex: number): string {
  return `${moduleEndpointId}:output:${outputIndex}`
}
