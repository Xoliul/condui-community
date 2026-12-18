import { useTranslation } from 'react-i18next'
import { renameProtectionLabel, selectOneWireProtection } from '@/handlers/properties/renameProtectionLabel'
import { getNameLabelTextRect } from '@/lib/layout/inlineLabelGeometry'
import { RenameLabelTarget } from './RenameLabelTarget'

/** Lets the name label of a regular protection (A1, B2, …) be renamed by double-click. */
export function ProtectionNameRenameTarget({
  protectionId,
  text,
  x,
  y,
  align,
}: {
  protectionId: string
  text: string
  x: number
  y: number
  align: 'left' | 'center' | 'right'
}) {
  const { t } = useTranslation()
  return (
    <RenameLabelTarget
      id={`protection-name:${protectionId}`}
      rect={getNameLabelTextRect(text, x, y, align)}
      text={text}
      ariaLabel={t('protections.nameOnDiagram', 'Protection name')}
      onSelect={() => selectOneWireProtection(protectionId)}
      onCommit={(typed) => {
        if (typed.trim() !== text.trim()) renameProtectionLabel(protectionId, typed)
      }}
    />
  )
}
