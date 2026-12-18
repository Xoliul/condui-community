import { startTransition, useCallback, useOptimistic, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal } from 'lucide-react'
import { afterNextPaint } from '@/utils/afterNextPaint'
import { CoreColourList, CoreSwatch, type CoreColourChange } from './CoreColourList'
import { buildCoreRows, type CoreColourSource } from './coreColourModel'

const PREVIEW_CORES = 8

const baseClass =
  'flex items-center gap-3 border-2 py-2 text-xs font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500'
const onClass = 'border-sky-500 bg-sky-50 dark:bg-sky-900/20 text-sky-700 dark:text-sky-300'
const offClass =
  'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:border-sky-300'

/**
 * "Core colours" toggle for the one-wire, previewing this cable's real swatches, joined to a "…"
 * button that opens the core list. Opening the list switches the colours on. The toggle answers
 * with the next frame: the button and the diagram change first, the edit is stored right after.
 */
export function CoreColourControl({
  source,
  enabled: stored,
  onToggle,
  onChange,
}: {
  source: CoreColourSource
  enabled: boolean
  /** Shows the switch on the diagram ahead of the edit. */
  onToggle?: (shown: boolean) => void
  onChange: (change: CoreColourChange) => void
}) {
  const { t } = useTranslation()
  const [anchor, setAnchor] = useState<HTMLElement | null>(null)
  const [enabled, setEnabled] = useOptimistic(stored)
  const toggle = () =>
    startTransition(async () => {
      setEnabled(!enabled)
      onToggle?.(!enabled)
      await afterNextPaint()
      onChange({ showConductorColours: !enabled })
    })
  const close = useCallback(() => setAnchor(null), [])
  const rows = buildCoreRows(source)
  if (rows.length === 0) return null
  const shown = rows.slice(0, PREVIEW_CORES)
  const label = t('wires.coreColours', 'Core colours')
  return (
    <div className="flex w-full" data-testid="core-colours-control">
      <button
        type="button"
        aria-pressed={enabled}
        data-testid="core-colours-toggle"
        onClick={toggle}
        className={`${baseClass} min-w-0 flex-1 rounded-l-md px-3 ${enabled ? onClass : offClass}`}
        title={label}
      >
        <span className="flex shrink-0 items-center gap-0.5" data-testid="core-colours-preview">
          {shown.map((row) => (
            <CoreSwatch key={row.position} code={row.code} size={11} />
          ))}
          {rows.length > shown.length ? (
            <span className="ml-0.5 text-[10px] leading-none">+{rows.length - shown.length}</span>
          ) : null}
        </span>
        <span className="truncate">{label}</span>
      </button>
      <button
        type="button"
        data-testid="core-colours-edit"
        aria-label={t('wires.editCoreColours', 'Edit core colours')}
        title={t('wires.editCoreColours', 'Edit core colours')}
        aria-haspopup="dialog"
        aria-expanded={anchor !== null}
        onClick={(event) => {
          if (anchor) {
            setAnchor(null)
            return
          }
          setAnchor(event.currentTarget)
          if (!enabled) onChange({ showConductorColours: true })
        }}
        className={`${baseClass} -ml-0.5 shrink-0 rounded-r-md px-2 ${enabled ? onClass : offClass}`}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden />
      </button>
      {anchor ? (
        <CoreColourList anchor={anchor} source={source} onChange={onChange} onClose={close} />
      ) : null}
    </div>
  )
}
