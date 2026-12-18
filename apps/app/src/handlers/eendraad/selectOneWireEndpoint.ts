import { useUIStore } from '@/stores/uiStore'

/** Selects one endpoint on the one-wire diagram, as a click on its symbol does. */
export function selectOneWireEndpoint(endpointId: string): void {
  useUIStore.getState().setSelection({ type: 'endpoint', ids: [endpointId] })
}
