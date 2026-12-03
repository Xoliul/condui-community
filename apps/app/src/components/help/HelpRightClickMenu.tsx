import { useCallback, useEffect, useState } from 'react'
import { CircleHelp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import ContextMenu from '@/components/common/ContextMenu'
import { openHelpForHit } from '@/handlers/help/helpActions'
import { helpHitForElement, type HelpHit } from '@/lib/help/helpTargets'

/** Where the browser's own menu (paste, open link) matters more than help. */
const NATIVE_MENU_SELECTOR = 'input, textarea, select, a[href], [contenteditable="true"]'

/**
 * Right-click on a side panel or other area that has no menu of its own. Canvases add the
 * same row to their own menu (`useHelpContextMenuItems`).
 */
export function HelpRightClickMenu() {
  const { t } = useTranslation()
  const [menu, setMenu] = useState<{ x: number; y: number; hit: HelpHit } | null>(null)
  const close = useCallback(() => setMenu(null), [])

  useEffect(() => {
    // Runs after the editor's own handlers, which mark the event when they show a menu.
    const onContextMenu = (event: MouseEvent) => {
      if (event.defaultPrevented || !(event.target instanceof Element)) return
      if (event.target.closest(NATIVE_MENU_SELECTOR) || window.getSelection()?.toString()) return
      const hit = helpHitForElement(event.target)
      if (!hit) return
      event.preventDefault()
      setMenu({ x: event.clientX, y: event.clientY, hit })
    }
    document.addEventListener('contextmenu', onContextMenu)
    return () => document.removeEventListener('contextmenu', onContextMenu)
  }, [])

  if (!menu) return null
  const { hit } = menu
  return (
    <div className="relative z-[10000]">
      <ContextMenu
        key={`${menu.x}:${menu.y}`}
        position={menu}
        onClose={close}
        items={[{
          label: t('help.with', { topic: hit.label ?? t(`help.topics.${hit.topicId}`) }),
          icon: <CircleHelp className="h-4 w-4" aria-hidden />,
          onClick: () => openHelpForHit(hit),
        }]}
      />
    </div>
  )
}
