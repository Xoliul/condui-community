import { useContext } from 'react'
import { Group, Text } from 'react-konva'
import { countSymbolLabelVisualLines } from '@/lib/symbolLabelMetrics'
import { measureSymbolLabelTextWidth } from '@/lib/symbolLabelTextWidth'
import { NoteEditContext } from '../noteEditContext'
import { SymbolNoteEditTarget } from './SymbolNoteEditTarget'

/** A supply device's note written bottom-to-top beside the trunk; double-click edits it. */
export function SupplyVerticalNote({
  owner,
  text,
  y,
  fontFamily,
  fontSize,
  color,
}: {
  owner: { id: string; notes?: string }
  text: string
  y: number
  fontFamily: string
  fontSize: number
  color: string
}) {
  const canEdit = useContext(NoteEditContext)
  const lineCount = countSymbolLabelVisualLines(text)
  return (
    <Group x={-(lineCount * fontSize) / 2} y={y} rotation={-90}>
      <Text name="supply-trunk-vertical-note" text={text} fontFamily={fontFamily} fontSize={fontSize} fill={color} wrap="none" listening={false} />
      {canEdit && (
        <SymbolNoteEditTarget
          kind="trunkDevice"
          owner={owner}
          rect={{ x: 0, y: 0, width: measureSymbolLabelTextWidth(text, fontFamily, fontSize), height: lineCount * fontSize }}
          fontSize={fontSize}
          color={color}
        />
      )}
    </Group>
  )
}
