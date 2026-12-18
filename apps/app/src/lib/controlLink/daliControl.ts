import type { Endpoint } from '@/types/schema'

/**
 * What takes a DALI address without hanging on the module: the fitting with its own driver, or the
 * transformer or rectifier that drives the lamps behind it. Power comes from its own circuit.
 */
const DALI_CONSUMER_SYMBOLS = new Set<string>([
  'light_point', 'light_spot', 'light_led', 'light_fluorescent', 'transformer', 'rectifier',
])

export function isDaliConsumer(endpoint: Pick<Endpoint, 'symbol' | 'domoticaChildProps'> | undefined): boolean {
  return endpoint?.symbol != null && !endpoint.domoticaChildProps && DALI_CONSUMER_SYMBOLS.has(endpoint.symbol)
}

/** A DALI controller, a gateway to DALI, or a module with a DALI bus output. */
export function isDaliCapable(module: Pick<Endpoint, 'domoticaProps'> | undefined): boolean {
  const props = module?.domoticaProps
  if (!props) return false
  return props.system === 'dali' || props.outputSystem === 'dali' ||
    [...(props.endpointOutputWires ?? []), ...(props.controlOutputWires ?? [])]
      .some((wire) => wire?.connectionType === 'bus' && wire.busSystem === 'dali')
}
