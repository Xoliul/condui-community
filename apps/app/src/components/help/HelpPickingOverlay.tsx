import { useEffect, useState } from 'react'
import { MousePointerClick } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cancelHelpPicking, pickHelpHit } from '@/handlers/help/helpActions'
import {
  HELP_OPENS_ATTRIBUTE,
  HELP_UI_ATTRIBUTE,
  createCanvasPartCache,
  helpTargetAtPoint,
  listHelpAreas,
  type HelpHit,
} from '@/lib/help/helpTargets'
import { KEYBOARD_OWNER_ATTRIBUTE } from '@/utils/keyboardOwner'

/** Pointer input the editor must not act on while the user is only pointing at things. */
const HELD_EVENTS = [
  'pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'touchend',
  'click', 'dblclick', 'contextmenu', 'dragstart', 'wheel',
] as const

/**
 * Help mode. Nothing is covered: input is held back at the window instead, so that menus
 * opened during help mode stay usable and their rows can be picked.
 */
export function HelpPickingOverlay() {
  const { t } = useTranslation()
  const [areas] = useState(() => listHelpAreas(document))
  const [hover, setHover] = useState<HelpHit | null>(null)
  // The wheel is held too, so the diagram parts stay put while picking.
  const [partsOf] = useState(createCanvasPartCache)

  useEffect(() => {
    const passes = (target: EventTarget | null) =>
      target instanceof Element && !!target.closest(`[${HELP_UI_ATTRIBUTE}], [${HELP_OPENS_ATTRIBUTE}]`)

    const onInput = (event: Event) => {
      if (passes(event.target)) return
      // Only a canvas has to hold still; lists and menus must scroll to reach what to pick.
      if (event.type === 'wheel' && !(event.target instanceof Element && event.target.closest('[data-viewport-canvas]'))) return
      // Cancelling a touch event would also cancel the click that does the picking.
      if (!event.type.startsWith('touch')) event.preventDefault()
      event.stopImmediatePropagation()
      if (event.type !== 'click' && event.type !== 'contextmenu') return
      const { clientX, clientY } = event as MouseEvent
      const hit = helpTargetAtPoint(document, clientX, clientY, partsOf)
      if (hit) pickHelpHit(hit)
    }
    const onMove = (event: PointerEvent) => {
      const overHelp = event.target instanceof Element && !!event.target.closest(`[${HELP_UI_ATTRIBUTE}]`)
      setHover(overHelp ? null : helpTargetAtPoint(document, event.clientX, event.clientY, partsOf))
    }
    const onKeyDown = (event: KeyboardEvent) => {
      // Editor shortcuts must not act, but keyboard users must still reach Cancel.
      if (event.key === 'Tab' || event.key === 'Enter' || event.key === ' ') return
      event.stopPropagation()
      if (event.key === 'Escape') {
        event.preventDefault()
        cancelHelpPicking()
      }
    }
    const options = { capture: true, passive: false }
    for (const type of HELD_EVENTS) window.addEventListener(type, onInput, options)
    window.addEventListener('pointermove', onMove, true)
    window.addEventListener('keydown', onKeyDown, true)
    return () => {
      for (const type of HELD_EVENTS) window.removeEventListener(type, onInput, options)
      window.removeEventListener('pointermove', onMove, true)
      window.removeEventListener('keydown', onKeyDown, true)
    }
  }, [partsOf])

  return (
    <div {...{ [HELP_UI_ATTRIBUTE]: '' }} data-testid="editor-help-picking" {...{ [KEYBOARD_OWNER_ATTRIBUTE]: 'always' }}>
      <style>{'html, html * { cursor: help !important; }'}</style>
      <div aria-hidden className="pointer-events-none fixed inset-0 z-[235] bg-slate-950/10" />
      {areas.map((area, index) => (
        <div key={index} aria-hidden style={area}
          className="pointer-events-none fixed z-[236] animate-pulse rounded-md border-2 border-dashed border-sky-400 motion-reduce:animate-none" />
      ))}
      {hover ? (
        <div aria-hidden style={hover.box}
          className="pointer-events-none fixed z-[237] flex items-start justify-center rounded-md border-[3px] border-sky-400 bg-sky-400/20">
          <span className={`absolute whitespace-nowrap ${hover.box.height > 120 ? 'top-2' : hover.box.top > 40 ? 'bottom-full mb-1' : 'top-full mt-1'} rounded-full bg-sky-400 px-3 py-1 text-xs font-semibold text-sky-950`}>
            {hover.label ?? t(`help.topics.${hover.topicId}`)}
          </span>
        </div>
      ) : null}
      <div role="status"
        className="fixed left-1/2 top-20 z-[238] flex w-max max-w-[calc(100vw-1rem)] -translate-x-1/2 items-center gap-3 rounded-full bg-sky-400 py-1.5 pl-4 pr-1.5 text-sm font-semibold text-sky-950 shadow-xl">
        <MousePointerClick className="h-5 w-5 shrink-0" aria-hidden />
        {t('help.pickingStatus')}
        <button type="button" onClick={cancelHelpPicking}
          className="rounded-full bg-sky-950 px-3 py-1.5 text-sky-50 hover:bg-sky-900">
          {t('common.cancel')}
        </button>
      </div>
    </div>
  )
}
