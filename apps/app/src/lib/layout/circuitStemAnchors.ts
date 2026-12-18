import type { Circuit } from '@/types/schema'
import { deriveWireAnchorKey } from '@/lib/projectV2/wireRuns'
import { getCircuitBranches } from './endpointChains'

/** Anchors of the first section of every branch: the pieces that carry the circuit's stem cable. */
export function getCircuitStemAnchors(circuit: Circuit): string[] {
  const domain = circuit.dcBusSource ? 'DC' : 'AC'
  return getCircuitBranches(circuit).flatMap((branch, index) => {
    const device = circuit.branches?.[index]?.branchDevices?.[0]
    const endpoint = branch.find((entry) => !entry.domoticaChildProps)
    const nodeRef = device
      ? `trunk-device:${device.id}`
      : endpoint
        ? `endpoint:${endpoint.id}`
        : undefined
    return nodeRef
      ? [deriveWireAnchorKey({ kind: 'circuit-section', circuitId: circuit.id, nodeRef, domain })]
      : []
  })
}
