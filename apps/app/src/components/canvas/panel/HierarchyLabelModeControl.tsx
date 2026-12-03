import { Tag } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { FloatingControl } from '@/components/canvas/FloatingControls'

export function HierarchyLabelModeControl({ active, onClick }: { active: boolean; onClick: () => void }) {
  const { t } = useTranslation()
  return (
    <FloatingControl
      icon={<Tag className="h-6 w-6" />}
      label={t('panelCanvas.labelMode', 'Label mode')} helpTopic="labelMode"
      variant="tool"
      side="left"
      active={active} hideInCanvasViewer
      triggerTestId="e2e-panel-label-mode"
      onClick={onClick}
    />
  )
}
