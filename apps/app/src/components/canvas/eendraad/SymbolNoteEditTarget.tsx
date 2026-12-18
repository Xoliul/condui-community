import { useTranslation } from 'react-i18next'
import { saveOwnerNotes, type NoteOwnerKind } from '@/handlers/properties/editNotesInline'
import type { LabelRect } from '@/lib/layout/inlineLabelGeometry'
import { RenameLabelTarget } from './RenameLabelTarget'

/** Double-click editing of a note painted next to a symbol, or of circuit notes. */
export function SymbolNoteEditTarget({
  kind,
  owner,
  rect,
  fontSize,
  color,
  onSelect,
}: {
  kind: NoteOwnerKind
  owner: { id: string; notes?: string }
  rect: LabelRect
  fontSize: number
  color: string
  onSelect?: () => void
}) {
  const { t } = useTranslation()
  return (
    <RenameLabelTarget
      id={`note:${owner.id}`}
      rect={rect}
      text={owner.notes ?? ''}
      ariaLabel={t('notes.editOnDiagram', 'Note')}
      hint={t('notes.editHint', 'Double-click to edit')}
      fontSize={fontSize}
      color={color}
      multiline
      onSelect={onSelect}
      onCommit={(typed) => {
        if (typed !== (owner.notes ?? '')) saveOwnerNotes(kind, owner.id, typed)
      }}
    />
  )
}
