import { useEffect, useMemo, useState } from 'react'
import { Group, Image, Rect, Text } from 'react-konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { useStoreWithEqualityFn } from 'zustand/traditional'
import { MultiplierBadge } from '@/components/canvas/eendraad/MultiplierBadge'
import { useCanvasFontFamily } from '@/editions/community/communityHooks'
import { INTERACTIVE_OVERLAY_EXPORT_NAME } from '@/lib/export/interactiveOverlayExport'
import { loadProcessedSymbol } from '@/lib/symbolImage'
import { planCategoryColor } from '@/lib/plan/planColors'
import {
  TELECOM_BOX_ARTWORK_PATH,
  TELECOM_BOX_CENTER_OFFSET,
  TELECOM_BOX_INNER,
  telecomOutletBoxText,
  telecomOutletCopyOffset,
  telecomOutletDrawnCopies,
  telecomOutletExtraWidth,
  telecomOutletLabelAnchor,
  telecomOutletTextRotationDeg,
} from '@/lib/plan/telecomOutletGeometry'
import { queryTelecomOutlets, type TelecomOutlet } from '@/lib/projectV2/telecomOutlets'
import { selectProjectPlanWiringVisibility } from '@/lib/projectV2/planWiring'
import { getSymbolById } from '@/lib/symbols'
import { SYMBOL_SIZE } from '@/lib/canvas/symbolGeometry'
import { useThemeColors } from '@/lib/theme/hooks'
import { useThemeContext } from '@/lib/theme/ThemeContext'
import { useSettingsStore } from '@/stores/settingsStore'
import {
  canvasSizeWithScreenMinimum,
  screenPxToCanvasUnits,
  SELECTION_OUTLINE_CORNER_RADIUS_PX,
  SELECTION_OUTLINE_CORNER_RADIUS_PX_MAX,
  SELECTION_OUTLINE_CORNER_RADIUS_PX_MIN,
  SELECTION_OUTLINE_STROKE_PX,
  SELECTION_OUTLINE_STROKE_PX_MAX,
  SELECTION_OUTLINE_STROKE_PX_MIN,
} from '@/constants/canvasConstants'
import { useProjectStore, type ProjectState } from '@/stores/projectStore'
import { useUIStore } from '@/stores/uiStore'
import { usePlanDragPosition } from '@/stores/planDragVisualStore'
import {
  commitTelecomOutletDrag,
  selectTelecomOutletFromPointer,
} from '@/handlers/plan/telecomOutletHandlers'
import type { Point } from '@/types/ui'

const HIT_FILL = 'rgba(0,0,0,0.001)'
type PointerEvent = KonvaEventObject<MouseEvent | TouchEvent>

interface PlanTelecomOutletsProps {
  floorId: string
  baseSymbolSizePx: number
  zoom: number
  /** Clicking and dragging; false in tools that suppress plan hit testing. */
  interactive: boolean
  showLabels: boolean
  labelFontSize: number
  snapPosition: (point: Point) => Point
}

/** Plan-only data outlets of the active floor: artwork, code text, count and label. */
export function PlanTelecomOutlets({ floorId, ...rest }: PlanTelecomOutletsProps) {
  const elements = useProjectStore((state: ProjectState) => state.currentProject?.elements)
  const outlets = useMemo(
    () => (elements ? queryTelecomOutlets({ elements }, floorId) : []),
    [elements, floorId]
  )
  const wiring = useProjectStore((state: ProjectState) =>
    state.currentProject ? selectProjectPlanWiringVisibility(state.currentProject) : undefined
  )
  const colorOverride = wiring?.colorCoded ? planCategoryColor('other', wiring.symbolColors) : undefined
  return (
    <>
      {outlets.map((outlet) => (
        <PlanTelecomOutletSymbol key={outlet.id} outlet={outlet} colorOverride={colorOverride} {...rest} />
      ))}
    </>
  )
}

function PlanTelecomOutletSymbol({
  outlet,
  baseSymbolSizePx,
  zoom,
  interactive,
  showLabels,
  labelFontSize,
  snapPosition,
  colorOverride,
}: Omit<PlanTelecomOutletsProps, 'floorId'> & { outlet: TelecomOutlet; colorOverride?: string }) {
  const colors = useThemeColors()
  const fontFamily = useCanvasFontFamily()
  const storeThemeMode = useSettingsStore((state) => state.theme.mode)
  const isDark = (useThemeContext() ?? storeThemeMode) === 'dark'
  const color = colorOverride ?? colors.symbolColor
  const svgPath = getSymbolById(outlet.symbolId)?.svgPath
  const [image, setImage] = useState<HTMLImageElement | null>(null)
  const [boxImage, setBoxImage] = useState<HTMLImageElement | null>(null)
  useEffect(() => {
    if (!svgPath) return
    let cancelled = false
    void loadProcessedSymbol(svgPath, isDark, colorOverride).then(
      (loaded) => {
        if (!cancelled) setImage(loaded)
      },
      () => undefined
    )
    return () => {
      cancelled = true
    }
  }, [svgPath, isDark, colorOverride])
  // Further connections draw only the box (no stem), so the stem never crosses the text.
  const needsBox = outlet.count > 1
  useEffect(() => {
    if (!needsBox) return
    let cancelled = false
    void loadProcessedSymbol(TELECOM_BOX_ARTWORK_PATH, isDark, colorOverride).then(
      (loaded) => {
        if (!cancelled) setBoxImage(loaded)
      },
      () => undefined
    )
    return () => {
      cancelled = true
    }
  }, [needsBox, isDark, colorOverride])

  const isSelected = useStoreWithEqualityFn(
    useUIStore,
    (state) => state.selection.type === 'telecomOutlet' && state.selection.ids.includes(outlet.id),
    (a, b) => a === b
  )
  const [hovered, setHovered] = useState(false)
  // Live position while the arrow keys nudge the outlet.
  const pos = usePlanDragPosition(outlet.id) ?? outlet.pos

  const size = baseSymbolSizePx
  const copies = telecomOutletDrawnCopies(outlet.count)
  const copyOffset = telecomOutletCopyOffset(size)
  const extraWidth = telecomOutletExtraWidth(outlet.count, size)
  const boxWidth = TELECOM_BOX_INNER.width * size
  const boxHeight = TELECOM_BOX_INNER.height * size
  const boxX = TELECOM_BOX_CENTER_OFFSET.x * size
  const textRotation = telecomOutletTextRotationDeg(outlet.rotationDeg)
  const boxText = telecomOutletBoxText(outlet)
  const labelAnchor = telecomOutletLabelAnchor(outlet.rotationDeg, outlet.count, size)

  const strokeWidth = screenPxToCanvasUnits(
    zoom,
    SELECTION_OUTLINE_STROKE_PX,
    SELECTION_OUTLINE_STROKE_PX_MIN,
    SELECTION_OUTLINE_STROKE_PX_MAX
  )
  const cornerRadius = screenPxToCanvasUnits(
    zoom,
    SELECTION_OUTLINE_CORNER_RADIUS_PX,
    SELECTION_OUTLINE_CORNER_RADIUS_PX_MIN,
    SELECTION_OUTLINE_CORNER_RADIUS_PX_MAX
  )
  const outlineWidth = canvasSizeWithScreenMinimum(zoom, size + extraWidth)
  const outlineHeight = canvasSizeWithScreenMinimum(zoom, size)

  const select = (event: PointerEvent) => {
    if (!interactive) return
    const suppression = window as Window & { __eendraSuppressNextElementTap?: boolean }
    if (suppression.__eendraSuppressNextElementTap) {
      suppression.__eendraSuppressNextElementTap = false
      return
    }
    event.cancelBubble = true
    if ('button' in event.evt && event.evt.button === 2) return
    const native = event.evt
    selectTelecomOutletFromPointer(outlet.id, {
      add: native.shiftKey,
      remove: !native.shiftKey && (native.altKey || native.ctrlKey || native.metaKey),
    })
  }

  if (!image || (needsBox && !boxImage)) return null
  return (
    <Group
      name={`telecom-outlet-${outlet.id}`}
      x={pos.x}
      y={pos.y}
      rotation={outlet.rotationDeg}
      draggable={interactive}
      listening={interactive}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onDragStart={() => {
        if (!isSelected) selectTelecomOutletFromPointer(outlet.id)
      }}
      onDragMove={(event) => {
        event.target.position(snapPosition({ x: event.target.x(), y: event.target.y() }))
      }}
      onDragEnd={(event) => {
        const pos = snapPosition({ x: event.target.x(), y: event.target.y() })
        // The committed project owns the position; snap back first so a refused move shows no drift.
        event.target.position({ x: outlet.pos.x, y: outlet.pos.y })
        commitTelecomOutletDrag({ floorId: outlet.floorId, outletId: outlet.id, pos, baseSymbolSizePx: size })
      }}
      onClick={select}
      onTap={select}
    >
      <Rect
        name={INTERACTIVE_OVERLAY_EXPORT_NAME}
        x={-size / 2}
        y={-size / 2}
        width={size + extraWidth}
        height={size}
        fill={HIT_FILL}
      />
      {Array.from({ length: copies }, (_, index) => (
        <Group key={index} x={index * copyOffset}>
          <Image
            image={index === 0 ? image : boxImage!}
            width={size}
            height={size}
            offsetX={size / 2}
            offsetY={size / 2}
            listening={false}
          />
          {boxText.text && (
            <Text
              text={boxText.text}
              x={boxX}
              y={0}
              width={boxHeight}
              height={boxWidth}
              offsetX={boxHeight / 2}
              offsetY={boxWidth / 2}
              rotation={textRotation}
              align="center"
              verticalAlign="middle"
              fontFamily={fontFamily}
              fontStyle="bold"
              fontSize={boxText.fontFraction * size}
              fill={color}
              wrap="none"
              listening={false}
            />
          )}
        </Group>
      ))}
      {outlet.count > copies && (
        <Group x={size / 2 + extraWidth / 2} y={-size / 2} rotation={-outlet.rotationDeg}>
          <MultiplierBadge
            count={outlet.count}
            anchorX={0}
            anchorY={0}
            fontFamily={fontFamily}
            fill={color}
            scale={size / SYMBOL_SIZE}
            onActivate={() => selectTelecomOutletFromPointer(outlet.id)}
          />
        </Group>
      )}
      {(isSelected || hovered) && interactive && (
        <Rect
          name={INTERACTIVE_OVERLAY_EXPORT_NAME}
          x={-outlineWidth / 2}
          y={-outlineHeight / 2}
          width={outlineWidth}
          height={outlineHeight}
          fill="transparent"
          stroke="#fbbf24"
          strokeWidth={strokeWidth}
          dash={isSelected ? undefined : [screenPxToCanvasUnits(zoom, 4, 2, 8), screenPxToCanvasUnits(zoom, 4, 2, 8)]}
          cornerRadius={cornerRadius}
          listening={false}
        />
      )}
      {showLabels && outlet.label && (
        <Text
          name="telecom-outlet-label"
          text={outlet.label}
          x={labelAnchor.x}
          y={labelAnchor.y}
          width={size * 6}
          offsetX={size * 3}
          rotation={-outlet.rotationDeg}
          align="center"
          fontFamily={fontFamily}
          fontSize={labelFontSize}
          fill={color}
          listening={false}
        />
      )}
    </Group>
  )
}
