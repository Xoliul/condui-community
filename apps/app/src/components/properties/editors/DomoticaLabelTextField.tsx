import { DebouncedTextarea } from '@/components/forms'
import { editProperties } from '@/handlers/properties/editProperties'
import type { Endpoint } from '@/types/schema'
import { labelClass, selectClass } from '../shared/propertiesSharedUtils'

/** The text inside a horizontal module body: the default word for the module until one is entered. */
export function DomoticaLabelTextField({
  endpointId,
  endpoint,
  t,
}: {
  endpointId: string
  endpoint: Endpoint
  t: (key: string, defaultValue?: string) => string
}) {
  const updateLabelText = (labelNotes: string) =>
    editProperties({ edits: [{ kind: 'endpoint', ids: [endpointId], set: { labelNotes } }] })
  return (
    <div>
      <label className={labelClass}>{t('endpoints.domotica.labelText', 'Label text')}</label>
      <DebouncedTextarea
        value={endpoint.labelNotes ?? ''}
        resetKey={endpointId}
        onCommit={updateLabelText}
        delayMs={500}
        rows={1}
        className={`${selectClass} resize-none`}
        placeholder={t('endpoints.domotica.bodyDefault', 'Domotica')}
      />
    </div>
  )
}
