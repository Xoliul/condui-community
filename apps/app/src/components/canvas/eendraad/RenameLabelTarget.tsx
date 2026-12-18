import { useEffect, useRef, useState } from 'react'
import { Label, Rect, Tag, Text } from 'react-konva'
import type Konva from 'konva'
import { useTranslation } from 'react-i18next'
import { useCanvasFontFamily } from '@/hooks/useCanvasFontFamily'
import { useSettingsStore } from '@/stores/settingsStore'
import { ONE_WIRE_NAME_LABEL_FONT_SIZE, type LabelRect } from '@/lib/layout/inlineLabelGeometry'
import { openInlineEditorOver } from '../noteInlineEdit'
import { getTextColor } from './canvasSymbols'

const SKY = '56, 189, 248'
const OUTLINE_PAD = 2
/** The hint waits for the pointer to rest, and stays one size on screen whatever the zoom. */
const HINT_DELAY_MS = 800
const HINT_FONT_PX = 9
const DOUBLE_CLICK_MS = 500

/**
 * The first click selects the owner, which can redraw the symbol in the selection overlay; Konva then
 * never sees two clicks on one node, so the pair is matched by the label's id.
 */
let lastClick: { id: string; at: number } | null = null

/**
 * A name label that renames in place: hovering outlines the text, resting on it shows a small hint,
 * a click selects the owner and a double-click opens the inline editor. Draw it only when editing is allowed.
 * `rect` is the text's box in the parent's coordinates; `onCommit` gets the typed text.
 */
export function RenameLabelTarget({
  id,
  rect,
  text,
  ariaLabel,
  hint,
  fontSize = ONE_WIRE_NAME_LABEL_FONT_SIZE,
  color,
  multiline,
  onSelect,
  onCommit,
}: {
  id: string
  rect: LabelRect
  text: string
  ariaLabel: string
  /** Hover hint; defaults to the rename hint. */
  hint?: string
  fontSize?: number
  color?: string
  multiline?: boolean
  /** Omit where a parent group already selects the owner on click. */
  onSelect?: () => void
  onCommit: (typed: string) => void
}) {
  const { t } = useTranslation()
  const fontFamily = useCanvasFontFamily()
  const isDark = useSettingsStore((state) => state.theme.mode === 'dark')
  const [hovered, setHovered] = useState(false)
  const [hintZoom, setHintZoom] = useState<number | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const stopHover = () => {
    window.clearTimeout(timer.current)
    setHovered(false)
    setHintZoom(null)
  }
  useEffect(() => () => window.clearTimeout(timer.current), [])

  const startHover = (event: Konva.KonvaEventObject<MouseEvent>) => {
    setHovered(true)
    const zoom = event.target.getLayer()?.scaleX() || 1
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setHintZoom(zoom), HINT_DELAY_MS)
  }

  const click = (event: { target: Konva.Node; cancelBubble: boolean }) => {
    const doubled = lastClick?.id === id && Date.now() - lastClick.at < DOUBLE_CLICK_MS
    lastClick = doubled ? null : { id, at: Date.now() }
    stopHover()
    onSelect?.()
    if (!doubled) return
    event.cancelBubble = true
    openInlineEditorOver(event.target, rect, {
      text,
      fontSize,
      fontFamily,
      color: color ?? getTextColor(isDark),
      ariaLabel,
      multiline,
      onCommit,
    })
  }

  return (
    <>
      <Rect
        {...rect}
        fill="transparent"
        onMouseEnter={startHover}
        onMouseLeave={stopHover}
        onClick={click}
        onTap={click}
      />
      {hovered && (
        <Rect
          x={rect.x - OUTLINE_PAD}
          y={rect.y - OUTLINE_PAD}
          width={rect.width + OUTLINE_PAD * 2}
          height={rect.height + OUTLINE_PAD * 2}
          cornerRadius={2}
          fill={`rgba(${SKY}, 0.07)`}
          stroke={`rgba(${SKY}, 0.5)`}
          strokeWidth={1}
          strokeScaleEnabled={false}
          listening={false}
        />
      )}
      {hintZoom != null && (
        <Label x={rect.x} y={rect.y - OUTLINE_PAD - 3} scaleX={1 / hintZoom} scaleY={1 / hintZoom} opacity={0.95} listening={false}>
          <Tag fill={isDark ? '#0f172a' : '#ffffff'} stroke={`rgba(${SKY}, 0.6)`} strokeWidth={0.5} cornerRadius={2} />
          <Text
            text={hint ?? t('domoticaRowLabel.renameHint', 'Double-click to rename')}
            fontSize={HINT_FONT_PX}
            fontFamily={fontFamily}
            fill={getTextColor(isDark)}
            padding={2}
          />
        </Label>
      )}
    </>
  )
}
