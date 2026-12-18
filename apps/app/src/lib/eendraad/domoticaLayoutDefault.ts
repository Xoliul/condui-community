/**
 * When a domotica module is drawn horizontal without anyone choosing it: as soon as another module
 * hangs on its outputs, or when it has more outputs than read well stacked vertically.
 */
import type { Circuit, Endpoint } from '@/types/schema'
import {
  getHorizontalDomoticaDrawBlock,
  getTopLevelDomoticaModules,
  type SupplySideOwner,
} from '@/lib/eendraad/horizontalDomoticaTerminal'
import { isHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'

/** The most outputs a module without nested modules keeps in the vertical layout by default. */
export const VERTICAL_DOMOTICA_MAX_OUTPUTS = 10

export function wantsHorizontalDomotica(circuit: Pick<Circuit, 'endpoints'>, module: Endpoint): boolean {
  return (module.domoticaProps?.endpointCount ?? 0) > VERTICAL_DOMOTICA_MAX_OUTPUTS ||
    circuit.endpoints.some((endpoint) => endpoint.symbol === 'domotica' && endpoint.domoticaChildProps?.parentEndpointId === module.id)
}

export function circuitWantsHorizontalDomotica(circuit: Pick<Circuit, 'endpoints' | 'branches'>): boolean {
  return getTopLevelDomoticaModules(circuit).some((module) => wantsHorizontalDomotica(circuit, module))
}

/** Draws every module of the circuit horizontal (they share one layout), or none when one of them cannot be. */
export function drawCircuitDomoticaHorizontal(circuit: Circuit, owner?: SupplySideOwner): boolean {
  const modules = getTopLevelDomoticaModules(circuit)
  if (modules.some((module) => getHorizontalDomoticaDrawBlock(circuit, module.id, owner) !== null)) return false
  for (const module of modules) module.domoticaProps = { ...module.domoticaProps, oneWireLayout: 'horizontal' }
  return true
}

/**
 * Applies the default to `circuit` when an edit made one of its modules cross the line. A module that
 * was already past it keeps the layout it has, so choosing Vertical afterwards sticks.
 */
export function applyDomoticaLayoutDefault(before: Circuit, circuit: Circuit, owner?: SupplySideOwner): boolean {
  if (circuit.endpoints.some((endpoint) => isHorizontalDomotica(endpoint))) return false
  const crossed = getTopLevelDomoticaModules(circuit).some((module) => {
    const old = before.endpoints.find((endpoint) => endpoint.id === module.id)
    return !!old && !old.domoticaChildProps && !wantsHorizontalDomotica(before, old) && wantsHorizontalDomotica(circuit, module)
  })
  return crossed && drawCircuitDomoticaHorizontal(circuit, owner)
}
