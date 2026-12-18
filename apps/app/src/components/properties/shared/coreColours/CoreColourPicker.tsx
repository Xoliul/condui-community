import { useEffect, useRef, type KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  SELECTABLE_BASE_COLOURS,
  conductorColourBackground,
  conductorColourOutline,
} from '@/lib/wires/conductorColours'
import { conductorColourLocalName } from '@/lib/wires/conductorColourLabels'
import { AnchoredPopover } from './AnchoredPopover'
import { splitCode } from './coreColourModel'

const swatchClass =
  'h-6 w-6 shrink-0 rounded-full border focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500'

function SwatchRow({
  label,
  choices,
  current,
  onPick,
  rowTestId,
  focusOnOpen = false,
}: {
  label: string
  choices: ReadonlyArray<string | null>
  current: string | null
  onPick: (code: string | null) => void
  rowTestId: string
  focusOnOpen?: boolean
}) {
  const { t } = useTranslation()
  const row = useRef<HTMLDivElement>(null)
  const focusable = choices.includes(current) ? current : choices[0]
  useEffect(() => {
    if (focusOnOpen) row.current?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus()
  }, [focusOnOpen])
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }
    const step = keys[event.key]
    if (!step) return
    const buttons = [...(row.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
    const at = buttons.indexOf(event.target as HTMLButtonElement)
    if (at < 0) return
    event.preventDefault()
    buttons[(at + step + buttons.length) % buttons.length]?.focus()
  }
  return (
    <div
      ref={row}
      role="toolbar"
      aria-label={label}
      data-testid={rowTestId}
      onKeyDown={move}
      className="flex flex-wrap gap-1.5"
    >
      {choices.map((code) => {
        const selected = code === current
        const name = code === null ? t('conductorColours.ringNone', 'None') : conductorColourLocalName({ code }, (key, fallback) => t(key, fallback))
        return (
          <button
            key={code ?? 'none'}
            type="button"
            title={name}
            aria-label={name}
            aria-pressed={selected}
            data-colour={code ?? 'none'}
            tabIndex={code === focusable ? 0 : -1}
            onClick={() => onPick(code)}
            className={`${swatchClass} ${selected ? 'ring-2 ring-sky-500 ring-offset-1 dark:ring-offset-gray-800' : ''} ${
              code === null ? 'border-dashed border-gray-400 bg-transparent text-xs text-gray-500' : ''
            }`}
            style={
              code === null
                ? undefined
                : { background: conductorColourBackground(code), borderColor: conductorColourOutline(code) }
            }
          >
            {code === null ? <span aria-hidden>∅</span> : null}
          </button>
        )
      })}
    </div>
  )
}

/**
 * The colour menu of one core: a single row of plain colours, and for control and `other` cables a
 * second row for the ring colour. Power cables close on a pick; the others stay open so the ring
 * can follow.
 */
export function CoreColourPicker({
  anchor,
  code,
  coreName,
  withRing,
  onPick,
  onClose,
}: {
  anchor: HTMLElement
  code: string
  coreName: string
  withRing: boolean
  onPick: (pick: { base: string } | { ring: string | undefined }) => void
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { base, ring } = splitCode(code)
  return (
    <AnchoredPopover
      anchor={anchor}
      placement="below"
      onClose={onClose}
      ariaLabel={t('conductorColours.pickColour', { defaultValue: 'Colour of {{core}}', core: coreName })}
      testId="core-colour-picker"
      className="w-[26rem] space-y-2"
    >
      <SwatchRow
        label={t('conductorColours.pickColour', { defaultValue: 'Colour of {{core}}', core: coreName })}
        choices={SELECTABLE_BASE_COLOURS}
        current={base ?? null}
        rowTestId="core-colour-base-row"
        focusOnOpen
        onPick={(next) => {
          if (!next) return
          onPick({ base: next })
          if (!withRing) onClose()
        }}
      />
      {withRing ? (
        <div className="space-y-1">
          <div className="text-[11px] font-medium text-gray-500 dark:text-gray-400">
            {t('conductorColours.ring', 'Ring')}
          </div>
          <SwatchRow
            label={t('conductorColours.ring', 'Ring')}
            choices={[null, ...SELECTABLE_BASE_COLOURS.filter((colour) => colour !== base)]}
            current={ring ?? null}
            rowTestId="core-colour-ring-row"
            onPick={(next) => onPick({ ring: next ?? undefined })}
          />
        </div>
      ) : null}
    </AnchoredPopover>
  )
}
