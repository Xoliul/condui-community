import { isSessionHiddenCanvasType } from '@/lib/viewport/sessionHiddenCanvasTypes'

/**
 * Cable routes, plan-estimated lengths, the cable schedule, and cable wires on the plan. Built into
 * hosted and community builds alike; on in development and E2E builds, elsewhere opt-in with
 * `VITE_ENABLE_CABLE_ROUTES=1` (or off anywhere with `0`). Independent of the Structural canvas,
 * which stays out of the community UI. Off in a shared link without its floor plan: symbols have
 * no positions there, so every estimated length would be made up.
 */
export function isCableRoutesEnabled(): boolean {
  if (isSessionHiddenCanvasType('plan')) return false
  // Read individual flags: copying import.meta.env bundles unrelated local configuration.
  // Headless command execution has no Vite environment.
  const flag = import.meta.env?.VITE_ENABLE_CABLE_ROUTES?.trim().toLowerCase()
  if (flag === '0' || flag === 'false' || flag === 'no' || flag === 'off') return false
  if (flag === '1' || flag === 'true' || flag === 'yes' || flag === 'on') return true
  return import.meta.env?.DEV === true || import.meta.env?.VITE_E2E === '1'
}
