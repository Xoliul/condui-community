import { useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { FloatingControl } from '../FloatingControls'
import { useViewportUIStore } from '@/components/viewport/ViewportUIStore'
import { OneWireLinkIcon } from '@/components/icons/UiIcons'
import { isOneWireLinkToolEnabled, setOneWireLinkToolActive, useOneWireLinkToolActive } from '@/handlers/eendraad/oneWireLinkTool'

/** The one-wire's Link tool button in the left tool bubble. */
export function OneWireLinkToolControl({ enabled }: { enabled: boolean }) {
  const { t } = useTranslation()
  const active = useOneWireLinkToolActive()
  const dateMode = useViewportUIStore((s) => s.eendraadDateMarkingMode)
  const setDateMode = useViewportUIStore((s) => s.setEendraadDateMarkingMode)
  const available = enabled && isOneWireLinkToolEnabled()
  // One tool at a time: the install date tool also takes over clicks on the one-wire.
  useEffect(() => {
    if (dateMode || !available) setOneWireLinkToolActive(false)
  }, [dateMode, available])
  if (!available) return null
  return (
    <FloatingControl
      icon={<OneWireLinkIcon className="h-5 w-5" />}
      label={t('oneWireLink.tool', 'Link')}
      tooltipDescription={t('oneWireLink.toolDescription', 'Drag a symbol onto another to link them')}
      variant="tool"
      side="left"
      active={active}
      onClick={() => {
        if (!active && dateMode) setDateMode(false)
        setOneWireLinkToolActive(!active)
      }}
    />
  )
}
