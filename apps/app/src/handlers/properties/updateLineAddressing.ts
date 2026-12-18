import { editProperties } from '@/handlers/properties/editProperties'
import { addressingEdits, type AddressingPatch } from '@/lib/controlLink/controlGroupChanges'
import type { AddressTableRow } from '@/lib/controlLink/addressTable'
import type { Endpoint } from '@/types/schema'

export type LineAddressingPatch = AddressingPatch

/** Writes one output line's channel and groups in one undo step. */
export function updateLineAddressing(endpoints: Endpoint[], patch: LineAddressingPatch) {
  const row = { endpointId: endpoints.at(-1)?.id, lineEndpointIds: endpoints.map((endpoint) => endpoint.id) } as AddressTableRow
  editProperties({ edits: addressingEdits([{ row, patch }], (id) => endpoints.find((endpoint) => endpoint.id === id)) })
}
