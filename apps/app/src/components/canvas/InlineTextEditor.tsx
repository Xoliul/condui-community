import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { useThemeColors } from '@/lib/theme/hooks'
import {
  computeInlineEditorBox,
  INLINE_EDITOR_MIN_WIDTH_PX,
  type InlineEditorNodeLike,
  type InlineEditorStageLike,
  type InlineEditorTransformLike,
  type InlineTextEditorAnchor,
} from './inlineTextEditorGeometry'

export type {
  InlineEditorNodeLike,
  InlineEditorStageLike,
  InlineTextEditorAnchor,
} from './inlineTextEditorGeometry'

export interface InlineTextEditorStyle {
  /** World units; multiplied by the current stage scale. */
  fontSize: number
  fontFamily?: string
  color?: string
  align?: 'left' | 'center' | 'right'
  multiline?: boolean
  placeholder?: string
  ariaLabel: string
}

export interface InlineTextEditorProps extends InlineTextEditorStyle {
  stageRef: RefObject<InlineEditorStageLike | null>
  /**
   * Node whose absolute transform maps `anchor` to container pixels when the camera lives on a
   * layer instead of the stage. Defaults to the stage.
   */
  worldRef?: RefObject<InlineEditorNodeLike | null>
  anchor: InlineTextEditorAnchor
  initialText: string
  /** Called exactly once with the typed text (Enter, blur, or the viewport moving under the editor). */
  onCommit: (text: string) => void
  /** Where the overlay is mounted; pass the owner document's body for a popup window. */
  portalTarget?: HTMLElement
  /** Called exactly once on Escape. Never called after a commit. */
  onCancel: () => void
}

function viewportKey(
  transform: InlineEditorTransformLike,
  rect: { left: number; top: number; width: number; height: number }
): string {
  return [...transform.getMatrix(), rect.left, rect.top, rect.width, rect.height].join('|')
}

const STAGE_VIEWPORT_EVENTS = 'dragmove xChange yChange scaleXChange scaleYChange'
const STAGE_VIEWPORT_ABORT_EVENTS = 'wheel dragstart'

/**
 * Plain-text editor drawn as an HTML overlay above a Konva stage.
 *
 * - Enter commits (single line, or multiline without Shift); Shift+Enter inserts a newline when
 *   `multiline`; blur commits; Escape cancels. Exactly one of `onCommit`/`onCancel` fires.
 * - If the stage is panned, zoomed, wheeled or resized while open, the current text is committed
 *   (the overlay would otherwise float at a stale position).
 * - All keyboard, clipboard, wheel and pointer events are stopped natively at the input, so global shortcuts
 *   (Delete, Ctrl+Z, Ctrl+K, Escape handlers, ...) and canvas tools never see them.
 * - Unmounting while open discards silently; the owner decides through `stop`.
 */
const INLINE_EDITOR_MIN_FONT_PX = 13
const INLINE_EDITOR_PADDING_PX = 6

export default function InlineTextEditor({
  stageRef,
  worldRef,
  anchor,
  initialText,
  fontSize,
  fontFamily,
  color,
  align = 'left',
  multiline = false,
  placeholder,
  ariaLabel,
  onCommit,
  onCancel,
  portalTarget = document.body,
}: InlineTextEditorProps) {
  const colors = useThemeColors()
  const fieldRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null)
  const finishedRef = useRef(false)
  const callbacksRef = useRef({ onCommit, onCancel })

  useLayoutEffect(() => {
    callbacksRef.current = { onCommit, onCancel }
  })

  const finish = (kind: 'commit' | 'cancel') => {
    if (finishedRef.current) return
    finishedRef.current = true
    const field = fieldRef.current
    if (kind === 'cancel') {
      callbacksRef.current.onCancel()
      return
    }
    const raw = field?.value ?? ''
    callbacksRef.current.onCommit(multiline ? raw : raw.replace(/[\r\n]+/g, ' '))
  }

  // Position, focus, viewport tracking and event isolation. Runs once per mounted editor; the
  // owner remounts it (new key) to edit another label.
  useEffect(() => {
    const stage = stageRef.current
    const field = fieldRef.current
    if (!stage || !field) return
    const container = stage.container()
    const world = worldRef?.current ?? stage
    const rect = () => container.getBoundingClientRect()
    const key = () => viewportKey(world.getAbsoluteTransform(), rect())

    const box = computeInlineEditorBox(world.getAbsoluteTransform(), rect(), anchor)
    const minWidth = INLINE_EDITOR_MIN_WIDTH_PX
    // At overview zoom the label is a few pixels tall; the field stays readable and grows around it.
    const fontPx = Math.max(fontSize * box.scale, INLINE_EDITOR_MIN_FONT_PX)
    const height = Math.max(box.height, fontPx * 1.5)
    const style = field.style
    style.left = `${box.left - INLINE_EDITOR_PADDING_PX}px`
    style.top = `${box.top + box.height / 2 - height / 2}px`
    style.minWidth = `${minWidth}px`
    style.width = `${Math.max(box.width + INLINE_EDITOR_PADDING_PX * 2, minWidth)}px`
    style.height = `${height}px`
    style.fontSize = `${fontPx}px`

    field.focus()
    field.select()

    const initialKey = key()
    const onViewportChange = () => {
      if (key() !== initialKey) finish('commit')
    }
    const onViewportAbort = () => finish('commit')
    stage.on(STAGE_VIEWPORT_EVENTS, onViewportChange)
    stage.on(STAGE_VIEWPORT_ABORT_EVENTS, onViewportAbort)
    if (world !== stage) world.on(STAGE_VIEWPORT_EVENTS, onViewportChange)
    const ownerWindow = container.ownerDocument.defaultView
    ownerWindow?.addEventListener('resize', onViewportChange)
    const observer =
      typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onViewportChange)
    observer?.observe(container)

    // Native listeners: stopping propagation here keeps the events from the window (global
    // shortcuts) and, by the same token, from React's root listener, so keys are handled here too.
    const stopNative = (event: Event) => event.stopPropagation()
    const onKeyDown = (event: KeyboardEvent) => {
      event.stopPropagation()
      if (event.isComposing) return
      if (event.key === 'Escape') {
        event.preventDefault()
        finish('cancel')
      } else if (event.key === 'Enter' && !(multiline && event.shiftKey)) {
        event.preventDefault()
        finish('commit')
      }
    }
    const nativeEvents = [
      'keyup',
      'keypress',
      'copy',
      'cut',
      'paste',
      'wheel',
      'mousedown',
      'pointerdown',
      'click',
      'dblclick',
      'contextmenu',
    ] as const
    for (const name of nativeEvents) field.addEventListener(name, stopNative)
    field.addEventListener('keydown', onKeyDown)

    return () => {
      stage.off(STAGE_VIEWPORT_EVENTS, onViewportChange)
      stage.off(STAGE_VIEWPORT_ABORT_EVENTS, onViewportAbort)
      if (world !== stage) world.off(STAGE_VIEWPORT_EVENTS, onViewportChange)
      ownerWindow?.removeEventListener('resize', onViewportChange)
      observer?.disconnect()
      for (const name of nativeEvents) field.removeEventListener(name, stopNative)
      field.removeEventListener('keydown', onKeyDown)
      // An unmount without a decision discards; it must not commit later through a stale blur.
      finishedRef.current = true
    }
    // The anchor, stage and style are fixed for the lifetime of one editing session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const fieldStyle = {
    position: 'fixed' as const,
    zIndex: 1000,
    boxSizing: 'border-box' as const,
    margin: 0,
    padding: `0 ${INLINE_EDITOR_PADDING_PX}px`,
    border: `2px solid ${colors.selectionColor}`,
    borderRadius: 4,
    boxShadow: '0 2px 10px rgba(0, 0, 0, 0.35)',
    outline: 'none',
    resize: 'none' as const,
    overflow: 'hidden',
    background: colors.background,
    color: color ?? 'inherit',
    fontFamily: fontFamily ?? 'inherit',
    lineHeight: 1.2,
    textAlign: align,
    whiteSpace: multiline ? ('pre-wrap' as const) : ('nowrap' as const),
  }

  const common = {
    ref: fieldRef,
    defaultValue: initialText,
    placeholder,
    'aria-label': ariaLabel,
    spellCheck: false,
    autoComplete: 'off',
    style: fieldStyle,
    onBlur: () => finish('commit'),
    onInput: (event: { currentTarget: HTMLElement }) => {
      const field = event.currentTarget
      if (multiline && field.scrollHeight > field.clientHeight) field.style.height = `${field.scrollHeight + 4}px`
    },
  }

  return createPortal(
    multiline ? <textarea {...common} rows={1} /> : <input {...common} type="text" />,
    portalTarget
  )
}
