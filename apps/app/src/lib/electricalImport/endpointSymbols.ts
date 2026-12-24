import { z } from 'zod'
import type { ElectricalImportDocument, ElectricalImportEndpoint } from './types'

const endpointSymbolSchema = z.object({
  /** Branch ref in the import document. */
  ref: z.string().trim().min(1),
  /** 0-based position in that branch's endpoints. */
  index: z.number().int().min(0),
  // Wire names; all of them are also Condui's own symbol ids.
  symbol: z.enum([
    'transformer',
    'rectifier',
    'inverter',
    'dc_dc_converter',
    'solar_panel',
    'battery',
  ]),
})

/** The exact symbol of an endpoint that import v1 can only call a generic appliance. */
export type ElectricalImportEndpointSymbol = z.infer<typeof endpointSymbolSchema>

/** Lenient: an unusable entry is dropped, never a failed scan. */
export function parseElectricalImportEndpointSymbols(
  value: unknown
): ElectricalImportEndpointSymbol[] | undefined {
  if (!Array.isArray(value)) return undefined
  const entries = value.flatMap((entry) => {
    const parsed = endpointSymbolSchema.safeParse(entry)
    return parsed.success ? [parsed.data] : []
  })
  return entries.length ? entries : undefined
}

/**
 * The document endpoints the entries address. An entry counts only when exactly one branch of the
 * document has its ref and the endpoint there is still a generic appliance, so an edited document
 * never turns another device into a converter.
 */
export function resolveImportEndpointSymbols(
  document: ElectricalImportDocument,
  entries: readonly ElectricalImportEndpointSymbol[] | undefined
): Map<ElectricalImportEndpoint, ElectricalImportEndpointSymbol['symbol']> {
  const resolved = new Map<ElectricalImportEndpoint, ElectricalImportEndpointSymbol['symbol']>()
  if (!entries?.length) return resolved
  // A hosted result is not schema-parsed, so optional collections may be absent.
  const circuits = [
    ...(document.panel.groups ?? []).flatMap((group) => group.circuits ?? []),
    ...(document.panel.circuits ?? []),
  ]
  const branchesByRef = new Map<string, ElectricalImportEndpoint[][]>()
  for (const branch of circuits.flatMap((circuit) => circuit.branches ?? [])) {
    const ref = branch.ref?.trim()
    if (ref) branchesByRef.set(ref, [...(branchesByRef.get(ref) ?? []), branch.endpoints ?? []])
  }
  for (const { ref, index, symbol } of entries) {
    const matches = branchesByRef.get(ref)
    const endpoint = matches?.length === 1 ? matches[0]![index] : undefined
    if (
      endpoint?.type === 'fixed_appliance' &&
      (endpoint.symbol == null || endpoint.symbol === 'fixed_appliance_generic')
    )
      resolved.set(endpoint, symbol)
  }
  return resolved
}
