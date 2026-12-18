import { useEffect, useRef, useState } from 'react'
import InlineTextEditor from './InlineTextEditor'
import type { InlineEditorNodeLike, InlineEditorStageLike } from './inlineTextEditorGeometry'
import { subscribeInlineTextEdit, type InlineTextEditRequest } from './inlineTextEditBus'

/** Mounts the inline text editor when a canvas asks for it through `requestInlineTextEdit`. */
export function InlineTextEditHost() {
  const [session, setSession] = useState<(InlineTextEditRequest & { id: number }) | null>(null)
  const stageRef = useRef<InlineEditorStageLike | null>(null)
  const worldRef = useRef<InlineEditorNodeLike | null>(null)
  const nextId = useRef(1)

  useEffect(
    () =>
      subscribeInlineTextEdit((request) => {
        stageRef.current = request.stage
        worldRef.current = request.world
        setSession({ ...request, id: nextId.current++ })
      }),
    []
  )

  if (!session) return null
  const finish = (text?: string) => {
    setSession(null)
    if (text !== undefined) session.onCommit(text)
  }
  return (
    <InlineTextEditor
      key={session.id}
      stageRef={stageRef}
      worldRef={worldRef}
      anchor={session.anchor}
      initialText={session.initialText}
      fontSize={session.fontSize}
      fontFamily={session.fontFamily}
      color={session.color}
      align={session.align}
      multiline={session.multiline}
      placeholder={session.placeholder}
      ariaLabel={session.ariaLabel}
      onCommit={finish}
      onCancel={() => finish()}
    />
  )
}
