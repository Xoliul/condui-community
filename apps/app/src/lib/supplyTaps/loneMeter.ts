import type { Circuit } from '@/types/schema'

/** A tap circuit that is nothing but a meter straight off the wire. */
export function isLoneMeterCircuit(circuit: Circuit): boolean {
  return (
    circuit.trunkDevices?.length === 1 &&
    circuit.trunkDevices[0]!.symbol === 'energy_meter' &&
    circuit.endpoints.length === 0 &&
    !circuit.branches?.length &&
    !circuit.subCircuitIds?.length
  )
}
