import type { Endpoint } from '@/types/schema'
import { DomoticaEndpointFields } from './DomoticaEndpointFields'

/** The drawing settings of a domotica module; its lines are named in the Domotics section. */
export function DomoticaEndpointSection(props: {
  endpointId: string
  endpoint: Endpoint
  onUpdate: (id: string, updates: Partial<Endpoint>) => void
  t: (key: string, defaultValue?: string) => string
}) {
  return (
    <DomoticaEndpointFields {...props} />
  )
}
