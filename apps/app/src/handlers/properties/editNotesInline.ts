import { updateCircuitProperties, updateEndpointProperties, updateTrunkProperties } from './editProperties'
import { updateNoteProperties } from './editGeneralProperties'
import { applyNoteTextEdit, noteToEditableText } from '@/lib/eendraad/notePlainText'
import type { Note } from '@/types/schema'

/** Which notes field a text on the diagram comes from. */
export type NoteOwnerKind = 'circuit' | 'endpoint' | 'trunkDevice'

export function saveOwnerNotes(kind: NoteOwnerKind, id: string, notes: string): void {
  if (kind === 'circuit') void updateCircuitProperties(id, { notes })
  else if (kind === 'endpoint') void updateEndpointProperties(id, { notes })
  else void updateTrunkProperties(id, { notes })
}

/** Saves a free note typed in the plain inline editor. */
export function saveFreeNoteText(note: Note, scope: 'oneWire' | 'sitplan', typed: string): void {
  if (typed === noteToEditableText(note.text ?? '')) return
  void updateNoteProperties(note.id, scope, { text: applyNoteTextEdit(note.text ?? '', typed) })
}
