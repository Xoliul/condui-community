import { memo, useCallback, useMemo } from 'react'
import { Group, Line, Rect, Text } from 'react-konva'
import { useClearHover, useEndpointSelected, useSetHover, useSetSelection } from '@/hooks/useCanvasUiStore'
import { useCanvasFontFamily } from '@/hooks/useCanvasFontFamily'
import { useSettingsStore } from '@/stores/settingsStore'
import { useUIStore } from '@/stores/uiStore'
import { getSecondaryTextColor } from './canvasSymbols'
import type { Endpoint } from '@/types/schema'
import type { Point } from '@/types/ui'
import { getVisibleCertificationLabelParts } from '@/lib/certificationLabels'
import { getVisibleConversionLabelParts, getVisibleEndpointNoteText } from '@/lib/conversionLabels'
import { useControlLinkNote } from '@/lib/controlLink/useControlLinkNote'
import { endpointSupportsMultiplier, getEndpointMultiplier } from '@/utils/endpointMultipliers'
import { applyMetadataCalloutMultiplier } from '@/lib/metadataCalloutGrouping'
import { translateMetadataCalloutLeaderStarts } from '@/lib/metadataCalloutOffset'
import { resolveMetadataCalloutSelection } from '@/lib/ui/metadataCalloutSelection'
import { useMetadataCalloutDrag } from './useMetadataCalloutDrag'

type EendraadPointerEvent = {
  cancelBubble: boolean
  evt: { button?: number; shiftKey?: boolean; altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean }
}

export interface EndpointMetadataCalloutData {
  x: number
  y: number
  width: number
  height: number
  leaderPoints: [number, number, number, number]
  leaderSegments?: Array<[number, number, number, number]>
  targetIds?: string[]
  totalMultiplier?: number
}

interface EndpointMetadataCalloutProps {
  endpoint: Endpoint
  position: Point
  metadataCallout: EndpointMetadataCalloutData
}

export const EndpointMetadataCallout = memo(function EndpointMetadataCallout({
  endpoint,
  position,
  metadataCallout,
}: EndpointMetadataCalloutProps) {
  const setSelection = useSetSelection()
  const setHover = useSetHover()
  const clearHover = useClearHover()
  const theme = useSettingsStore((state) => state.theme)
  const fontFamily = useCanvasFontFamily()
  const isSelected = useEndpointSelected(endpoint)
  const selection = useUIStore((state) => state.selection)
  const hover = useUIStore((state) => state.hover)
  const controlLinkNote = useControlLinkNote(endpoint)
  const metadataLabelItems = useMemo(() => {
    const noteText = getVisibleEndpointNoteText(endpoint, controlLinkNote)
    const items = [
      ...getVisibleConversionLabelParts(endpoint),
      ...getVisibleCertificationLabelParts(endpoint),
      ...(noteText ? [{ key: 'endpointNotes' as const, text: noteText, owner: (metadataCallout.targetIds?.length ?? 0) > 1 ? undefined : endpoint }] : []),
    ]
    const multiplier = endpointSupportsMultiplier(endpoint) ? getEndpointMultiplier(endpoint) : 1
    return applyMetadataCalloutMultiplier(items, metadataCallout.totalMultiplier ?? multiplier)
  }, [controlLinkNote, endpoint, metadataCallout.targetIds, metadataCallout.totalMultiplier])
  const calloutDrag = useMetadataCalloutDrag(
    { type: 'endpoint', id: endpoint.id },
    { x: metadataCallout.x, y: metadataCallout.y }
  )
  const leaderSegments = useMemo(
    () =>
      translateMetadataCalloutLeaderStarts(
        metadataCallout.leaderSegments ?? [metadataCallout.leaderPoints],
        calloutDrag.dx,
        calloutDrag.dy
      ),
    [calloutDrag.dx, calloutDrag.dy, metadataCallout.leaderPoints, metadataCallout.leaderSegments]
  )

  const handleClick = useCallback(
    (event: unknown) => {
      const e = event as EendraadPointerEvent
      e.cancelBubble = true
      if (e.evt.button != null && e.evt.button !== 0) return
      const targetIds = metadataCallout.targetIds?.length
        ? metadataCallout.targetIds
        : [endpoint.id]
      setSelection(
        resolveMetadataCalloutSelection(selection, targetIds, {
          extend: !!e.evt.shiftKey,
          toggle: !!(e.evt.altKey || e.evt.ctrlKey || e.evt.metaKey),
        })
      )
    },
    [endpoint.id, metadataCallout.targetIds, selection, setSelection]
  )

  const handleMouseEnter = useCallback(
    (event: unknown) => {
      const e = event as EendraadPointerEvent
      e.cancelBubble = true
      const targetIds = metadataCallout.targetIds?.length
        ? metadataCallout.targetIds
        : [endpoint.id]
      setHover({ type: 'endpoint', ids: targetIds })
    },
    [endpoint.id, metadataCallout.targetIds, setHover]
  )

  const handleMouseLeave = useCallback(
    (event: unknown) => {
      const e = event as EendraadPointerEvent
      e.cancelBubble = true
      const targetIds = metadataCallout.targetIds?.length
        ? metadataCallout.targetIds
        : [endpoint.id]
      if (
        hover.type === 'endpoint' &&
        targetIds.every((id) => hover.ids.includes(id))
      ) {
        clearHover()
      }
    },
    [clearHover, endpoint.id, hover, metadataCallout.targetIds]
  )

  if (metadataLabelItems.length === 0) return null

  return (
    <Group x={position.x} y={position.y}>
      {leaderSegments.map(
        (leaderPoints, index) => (
          <Line
            key={`metadata-leader-${index}`}
            points={leaderPoints}
            stroke={getSecondaryTextColor(theme?.mode === 'dark')}
            strokeWidth={0.7}
            dash={[3, 3]}
            listening={false}
          />
        )
      )}
      <Group
        x={calloutDrag.x}
        y={calloutDrag.y}
        draggable={calloutDrag.draggable}
        {...calloutDrag.dragHandlers}
        onClick={handleClick}
        onTap={handleClick}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <Rect
          width={metadataCallout.width}
          height={metadataCallout.height}
          stroke={getSecondaryTextColor(theme?.mode === 'dark')}
          strokeWidth={isSelected ? 1.2 : 0.7}
          cornerRadius={2}
          fill="transparent"
        />
        <Text
          x={5}
          y={5}
          width={metadataCallout.width - 10}
          height={metadataCallout.height - 10}
          text={metadataLabelItems.map((part) => part.text).join('\n')}
          fontFamily={fontFamily}
          fontSize={8}
          lineHeight={1.25}
          fill={getSecondaryTextColor(theme?.mode === 'dark')}
          wrap="word"
          listening={false}
        />
      </Group>
    </Group>
  )
})

