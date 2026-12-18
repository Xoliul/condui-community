import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { RotateCcw } from 'lucide-react'
import type { CableSpec } from '@/types/schema'
import type { CoreScheme } from '@/types/coreScheme'
import {
  conductorColourBackground,
  conductorColourOutline,
} from '@/lib/wires/conductorColours'
import { conductorColourLocalName } from '@/lib/wires/conductorColourLabels'
import type { CoreEdit } from '@/lib/wires/coreColourEdits'
import { AnchoredPopover } from './AnchoredPopover'
import { CoreColourPicker } from './CoreColourPicker'
import {
  allowsRingColour,
  buildCoreRows,
  cableWithPreset,
  neutralFixEdit,
  pickedCode,
  presetChoices,
  resetEdits,
  type CoreColourSource,
  type CoreRow,
} from './coreColourModel'

export interface CoreColourChange {
  cable?: CableSpec
  cores?: CoreEdit[]
  showConductorColours?: boolean
}

const iconButton =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-gray-500 hover:bg-gray-100 hover:text-gray-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-100'

export function CoreSwatch({ code, size = 16 }: { code: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="inline-block shrink-0 rounded-full border"
      style={{ width: size, height: size, background: conductorColourBackground(code), borderColor: conductorColourOutline(code) }}
    />
  )
}

/** The colours of one cable: preset and exactly one row per conductor; the cable's own count decides how many. */
export function CoreColourList({
  anchor,
  source,
  onChange,
  onClose,
}: {
  anchor: HTMLElement
  source: CoreColourSource
  onChange: (change: CoreColourChange) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const tr = useCallback((key: string, fallback: string) => t(key, fallback), [t])
  const { cable, conductors, phases } = source
  const rows = buildCoreRows(source)
  const presets = presetChoices(cable)
  const [picking, setPicking] = useState<{ position: number; anchor: HTMLElement } | null>(null)
  const closePicker = useCallback(() => setPicking(null), [])
  const authoredCores = conductors.some((core) => core.colourCode !== undefined || core.marking !== undefined)
  const fix = neutralFixEdit(rows, phases)
  const anyAuthored = rows.some((row) => row.authored || row.hasMarking)
  const rowName = (row: CoreRow) =>
    row.label || t('conductorColours.core', { defaultValue: 'Core {{position}}', position: row.position + 1 })
  const pickedRow = picking ? rows.find((row) => row.position === picking.position) : undefined

  return (
    <AnchoredPopover
      anchor={anchor}
      placement="side"
      onClose={onClose}
      ariaLabel={t('conductorColours.listTitle', 'Core colours')}
      testId="core-colour-list"
      className="w-72 space-y-2"
    >
      {presets.length > 0 ? (
        <select
          aria-label={t('conductorColours.preset', 'Preset')}
          data-testid="core-colour-preset"
          value={cable.coreScheme && presets.includes(cable.coreScheme) ? cable.coreScheme : ''}
          onChange={(event) => {
            const scheme = (event.target.value || undefined) as CoreScheme | undefined
            onChange({ cable: cableWithPreset(cable, scheme, authoredCores) })
          }}
          className="w-full rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
        >
          <option value="">{t('conductorColours.presetStandard', 'Standard')}</option>
          {presets.map((scheme) => (
            <option key={scheme} value={scheme}>
              {t(`conductorColours.scheme.${scheme}`, scheme)}
            </option>
          ))}
        </select>
      ) : null}
      <ul className="space-y-1" data-testid="core-colour-rows">
        {rows.map((row) => (
          <li key={row.position} className="flex items-center gap-2" data-testid="core-colour-row">
            {row.labelEditable ? (
              <input
                key={`${row.position}-${row.label}`}
                type="text"
                defaultValue={row.label}
                maxLength={32}
                aria-label={t('conductorColours.coreLabel', {
                  defaultValue: 'Label of core {{position}}',
                  position: row.position + 1,
                })}
                onBlur={(event) => {
                  const value = event.target.value.trim()
                  if (value !== row.label) onChange({ cores: [{ position: row.position, marking: value || null }] })
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur()
                }}
                className="w-14 shrink-0 rounded border border-gray-300 bg-white px-1.5 py-1 text-xs text-gray-900 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
              />
            ) : (
              <span className="w-14 shrink-0 truncate text-xs font-medium text-gray-700 dark:text-gray-200" title={row.label}>
                {row.label || '–'}
              </span>
            )}
            <button
              type="button"
              disabled={row.isPE}
              data-testid="core-colour-swatch"
              data-colour={row.code}
              aria-label={`${rowName(row)}: ${conductorColourLocalName(row, tr)}`}
              onClick={(event) => {
                const button = event.currentTarget
                setPicking((current) => (current?.position === row.position ? null : { position: row.position, anchor: button }))
              }}
              className="rounded-md border border-transparent p-0.5 hover:border-gray-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-default disabled:hover:border-transparent dark:hover:border-gray-500"
            >
              <CoreSwatch code={row.code} size={20} />
            </button>
            <span className="min-w-0 flex-1 truncate text-xs text-gray-600 dark:text-gray-300">
              {conductorColourLocalName(row, tr)}
            </span>
            {row.authored || row.hasMarking ? (
              <button
                type="button"
                className={iconButton}
                title={t('conductorColours.resetCore', 'Reset core')}
                aria-label={t('conductorColours.resetCore', 'Reset core')}
                onClick={() => onChange({ cores: resetEdits(rows, row.position) })}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : (
              <span className="h-6 w-6 shrink-0" aria-hidden />
            )}
          </li>
        ))}
      </ul>
      {fix ? (
        <p
          className="flex items-center justify-between gap-2 rounded-md bg-sky-50 px-2 py-1.5 text-xs text-sky-800 dark:bg-sky-900/20 dark:text-sky-200"
          data-testid="core-colour-neutral-hint"
        >
          <span>{t('conductorColours.neutralNotBlue', 'The neutral is not on the blue core.')}</span>
          <button
            type="button"
            className="shrink-0 font-medium underline"
            onClick={() => onChange({ cores: fix })}
          >
            {t('conductorColours.fix', 'Fix')}
          </button>
        </p>
      ) : null}
      <div className="flex justify-end">
        <button
          type="button"
          data-testid="core-colour-reset"
          disabled={!anyAuthored}
          className="rounded-md px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-45 dark:text-gray-300 dark:hover:bg-gray-700"
          onClick={() => onChange({ cores: resetEdits(rows) })}
        >
          {t('conductorColours.reset', 'Reset')}
        </button>
      </div>
      {picking && pickedRow ? (
        <CoreColourPicker
          anchor={picking.anchor}
          code={pickedRow.code}
          coreName={rowName(pickedRow)}
          withRing={allowsRingColour(cable)}
          onClose={closePicker}
          onPick={(pick) => {
            const colourCode = pickedCode(pickedRow.code, pick)
            if (colourCode) onChange({ cores: [{ position: pickedRow.position, colourCode }] })
          }}
        />
      ) : null}
    </AnchoredPopover>
  )
}
