import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Eye, EyeOff } from 'lucide-react'
import { DebouncedTextInput } from '@/components/forms'
import { updateEndpointProperties } from '@/handlers/properties/editProperties'
import { getConnectionDirection } from '@/lib/controlLink/controlLink'
import type { DomoticaModuleLine } from '@/lib/eendraad/domoticaModuleLines'
import {
  isDomoticaRowLabelVisible,
  withDomoticaRowLabelVisibility,
} from '@/lib/eendraad/domoticaRowLabel'
import { labelClass, visibilityToggleClass } from '../shared/propertiesSharedUtils'

/** The module's inputs and outputs as a numbered map; the clicked line's fields show below it. */
export function DomoticaLineMap({
  lines,
  isBus,
  fedName,
  renderLine,
}: {
  lines: DomoticaModuleLine[]
  isBus: (line: DomoticaModuleLine) => boolean
  /** Name of the circuit an output without symbols feeds, if it feeds one. */
  fedName: (line: DomoticaModuleLine) => string | undefined
  renderLine: (line: DomoticaModuleLine) => ReactNode
}) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<number>()
  if (lines.length === 0) return null
  const line = lines.find((entry) => entry.number === selected)
  const fed = line && fedName(line)
  return (
    <div className="space-y-2" data-testid="domotica-line-map">
      <div className={labelClass}>{t('endpoints.domotica.map', 'Inputs and outputs')}</div>
      <div className="grid grid-cols-2 gap-1">
        {lines.map((entry) => {
          const feeds = fedName(entry)
          const used = entry.primary != null || feeds != null
          const input = entry.primary != null && getConnectionDirection(entry.primary) === 'input'
          return (
            <button
              key={entry.number}
              type="button"
              aria-pressed={entry.number === selected}
              title={feeds ?? entry.name}
              onClick={() => setSelected(entry.number === selected ? undefined : entry.number)}
              className={`min-w-0 rounded border px-1.5 py-1 text-left ${used ? 'border-gray-300 dark:border-gray-600' : 'border-dashed border-gray-300 dark:border-gray-600'} ${entry.number === selected ? 'ring-2 ring-sky-500' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}
            >
              <span className="flex items-baseline justify-between gap-1 text-[10px] leading-none text-gray-500 dark:text-gray-400">
                <span className="tabular-nums">{entry.number}</span>
                {used && <span>
                  {input ? t('endpoints.domotica.lineIn', 'IN') : t('endpoints.domotica.lineOut', 'OUT')}
                  {isBus(entry) && ` · ${t('endpoints.controlLink.bus', 'Bus').toLowerCase()}`}
                </span>}
              </span>
              <span className={`block truncate text-xs ${used ? 'text-gray-900 dark:text-gray-100' : 'text-gray-400 dark:text-gray-500'}`}>
                {feeds ?? entry.name}
              </span>
            </button>
          )
        })}
      </div>
      {line && (
        <div key={line.number} className="space-y-2 rounded-md border border-gray-200 p-2 dark:border-gray-700">
          {!line.primary && !fed && (
            <p className="text-sm text-gray-500 dark:text-gray-400">
              {t('endpoints.domotica.emptyLine', 'Nothing is drawn on this line yet.')}
            </p>
          )}
          {line.root && <LineName line={line} root={line.root} />}
          {(line.primary || fed) && renderLine(line)}
        </div>
      )}
    </div>
  )
}

function LineName({ line, root }: { line: DomoticaModuleLine; root: NonNullable<DomoticaModuleLine['root']> }) {
  const { t } = useTranslation()
  const visible = isDomoticaRowLabelVisible(root)
  const label = t('domoticaRowLabel.editOnDiagram', 'Output name')
  return (
    <div className="flex min-w-0 items-center gap-2">
      <DebouncedTextInput
        type="text"
        aria-label={label}
        autoComplete="off"
        value={line.name}
        resetKey={`${root.id}:${line.name}`}
        onCommit={(typed) => updateEndpointProperties(line.primary!.id, { label: typed })}
        className="min-w-0 flex-1 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:border-sky-500 focus:ring-2 focus:ring-sky-500 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100"
      />
      <button
        type="button"
        onClick={() => updateEndpointProperties(root.id, {
          symbolLabelDisplay: withDomoticaRowLabelVisibility(root.symbolLabelDisplay, !visible),
        })}
        className={visibilityToggleClass(visible)}
        title={t('domoticaRowLabel.toggleVisibility', 'Show or hide label on diagram')}
      >
        {visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
      </button>
    </div>
  )
}
