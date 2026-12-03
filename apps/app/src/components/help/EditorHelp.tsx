import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { closeHelp, isHelpClosed, openWelcomeHelp } from '@/handlers/help/helpActions'
import { useHelpStore } from '@/stores/helpStore'
import { HelpPanel, type HelpPanelProps } from './HelpPanel'
import { HelpPickingOverlay } from './HelpPickingOverlay'
import { HelpRightClickMenu } from './HelpRightClickMenu'
import { defaultHelpPanelPosition } from './helpPanelPosition'

interface EditorHelpProps extends Omit<HelpPanelProps, 'position'> {
  /** First visit: open help on its start page as the welcome. */
  welcome?: boolean
  onWelcomeClosed?: () => void
}

/** Mounted once per editor. Help never blocks the canvas. */
export function EditorHelp({ welcome = false, onWelcomeClosed, ...panel }: EditorHelpProps) {
  const view = useHelpStore((state) => state.view)
  const position = useHelpStore((state) => state.position)
  const welcomeShown = useRef(false)

  useEffect(() => {
    if (welcome && !welcomeShown.current) {
      welcomeShown.current = true
      openWelcomeHelp()
    }
  }, [welcome])

  useEffect(() => {
    if (view === 'closed' && welcome && welcomeShown.current && isHelpClosed()) {
      onWelcomeClosed?.()
    }
  }, [view, welcome, onWelcomeClosed])

  // Leaving the editor closes help, so it doesn't reappear in the next project.
  useEffect(() => closeHelp, [])

  return createPortal(
    <>
      <HelpRightClickMenu />
      {view === 'picking' ? <HelpPickingOverlay /> : null}
      {view === 'home' || view === 'topic' ? (
        <HelpPanel {...panel} position={position ?? defaultHelpPanelPosition(window.innerWidth)} />
      ) : null}
    </>,
    document.body,
  )
}
