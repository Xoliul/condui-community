import { useState } from 'react'
import { CircleHelp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ContextMenuItem } from '@/components/common/ContextMenu'
import { openHelpForHit } from '@/handlers/help/helpActions'
import { helpTargetAtPoint } from '@/lib/help/helpTargets'

/**
 * The "Help with …" rows for a context menu opened at `position`. Resolved on the first
 * render, before the menu and its backdrop cover what was right-clicked.
 */
export function useHelpContextMenuItems(
  position: { x: number; y: number },
  ownerDocument: Document,
): ContextMenuItem[] {
  const { t } = useTranslation()
  // Help lives in the main window; popped-out canvases have no panel to open.
  const [target] = useState(() => {
    if (ownerDocument !== globalThis.document) return null
    try {
      return helpTargetAtPoint(ownerDocument, position.x, position.y)
    } catch {
      // A failed help lookup must never cost the menu its own actions.
      return null
    }
  })
  if (!target) return []
  return [
    { label: '', onClick: () => {}, separator: true },
    {
      label: t('help.with', { topic: target.label ?? t(`help.topics.${target.topicId}`) }),
      icon: <CircleHelp className="h-4 w-4" aria-hidden />,
      onClick: () => openHelpForHit(target),
    },
  ]
}
