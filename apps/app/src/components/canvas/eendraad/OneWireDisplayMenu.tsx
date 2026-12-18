import { useState } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FloatingControl } from '@/components/canvas/FloatingControls'
import { editProperties } from '@/handlers/properties/editProperties'
import {
  ONE_WIRE_CAPTION_KINDS,
  type OneWireCaptionKind,
} from '@/lib/eendraad/oneWireCaptionMask'
import { getProjectElectricalInstallation } from '@/lib/projectV2/electrical'
import { supportsExplicitPhaseSelection } from '@/lib/wires/phaseAssignment'
import { liveProjectSession } from '@/stores/liveProjectCommandSession'
import { useProjectStore } from '@/stores/projectStore'

/** The captions whose stored per-circuit choice "show on all feeders" can switch on. */
const APPLIED_KINDS = ['cableSpec', 'fireClass', 'cableLength', 'conductorColours'] as const

/** Prototype: display-only eyes for the circuit captions, and one action that writes them to every feeder. */
export function OneWireDisplayMenu({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const { t } = useTranslation()
  const project = useProjectStore((state) => state.currentProject)
  const installation = project ? getProjectElectricalInstallation(project) : undefined
  const system = installation?.nominalVoltage.system
  const hidden = new Set<OneWireCaptionKind>(installation?.oneWireHiddenCaptions)
  const [applied, setApplied] = useState<{ count: number; revision: string } | null>(null)
  const title = t('canvas.eendraadDisplay.title')

  const shown = APPLIED_KINDS.filter((kind) => !hidden.has(kind))
  const apply = () => {
    const outcome = editProperties({
      actions: shown.map((label) => ({ kind: 'oneWireLabelVisibility', label, visible: true })),
    })
    if (!outcome) return
    const circuits = new Set(
      outcome.results.flatMap((result) =>
        result.changed.filter((ref) => ref.kind === 'circuit').map((ref) => ref.id)
      )
    )
    setApplied({ count: circuits.size, revision: outcome.revision })
  }

  const row = (kind: OneWireCaptionKind) => {
    if (kind === 'phase' && !(system && supportsExplicitPhaseSelection(system))) return null
    const visible = !hidden.has(kind)
    // Fire class and length are lines of the cable caption.
    const dimmed = !visible || ((kind === 'fireClass' || kind === 'cableLength') && hidden.has('cableSpec'))
    const Icon = visible ? Eye : EyeOff
    return (
      <button
        key={kind}
        type="button"
        aria-pressed={visible}
        data-testid={`eendraad-display-${kind}`}
        onClick={() =>
          editProperties({
            actions: [{ kind: 'oneWireCaptionDisplay', caption: kind, visible: !visible }],
          })
        }
        className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-gray-700 hover:bg-gray-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-gray-200 dark:hover:bg-gray-700 ${
          dimmed ? 'opacity-45' : ''
        }`}
      >
        <Icon className="h-4 w-4 shrink-0" aria-hidden />
        <span className="min-w-0 flex-1">{t(`canvas.eendraadDisplay.${kind}`)}</span>
      </button>
    )
  }

  return (
    <FloatingControl
      icon={<Eye className="h-5 w-5" aria-hidden />}
      label={title}
      triggerTestId="eendraad-display-menu"
      variant="menu"
      side="right"
      open={open}
      onOpenChange={(next) => {
        if (!next) setApplied(null)
        onOpenChange(next)
      }}
    >
      <div className="max-h-[70vh] w-[250px] max-w-full overflow-y-auto rounded-md border border-gray-200 bg-white p-1.5 text-xs shadow-lg dark:border-gray-700 dark:bg-gray-800">
        {ONE_WIRE_CAPTION_KINDS.map(row)}
        <div className="mt-1.5 border-t border-gray-200 pt-1.5 dark:border-gray-700">
          <button
            type="button"
            data-testid="eendraad-display-apply"
            disabled={shown.length === 0}
            onClick={apply}
            className="w-full rounded-md bg-sky-600 px-3 py-1.5 text-center font-medium text-white hover:bg-sky-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-500 disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:bg-sky-600"
          >
            {t('canvas.eendraadDisplay.apply')}
          </button>
          {applied ? (
            <div
              role="status"
              data-testid="eendraad-display-applied"
              className="mt-1.5 flex items-center justify-between gap-2 px-1 text-gray-600 dark:text-gray-300"
            >
              <span>{t('canvas.eendraadDisplay.applied', { count: applied.count })}</span>
              {applied.count > 0 && liveProjectSession.revision === applied.revision ? (
                <button
                  type="button"
                  data-testid="eendraad-display-undo"
                  onClick={() => {
                    liveProjectSession.undo()
                    setApplied(null)
                  }}
                  className="shrink-0 rounded px-1.5 py-0.5 font-medium text-sky-700 hover:bg-sky-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 dark:text-sky-300 dark:hover:bg-gray-700"
                >
                  {t('canvas.eendraadDisplay.undo')}
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>
    </FloatingControl>
  )
}
