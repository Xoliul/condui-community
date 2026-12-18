import { useRef, useState } from 'react'
import { Arrow, Circle, Group, Line, Rect } from 'react-konva'
import { useUIStore } from '@/stores/uiStore'
import { usePlanDragPositionsMap } from '@/stores/planDragVisualStore'
import type { Point } from '@/types/ui'
import { CANVAS_MOVE_TARGET_NAME } from '@/lib/canvas/canvasCursor'
import {
  SELECTION_OUTLINE_CORNER_RADIUS_PX,
  SELECTION_OUTLINE_CORNER_RADIUS_PX_MAX,
  SELECTION_OUTLINE_CORNER_RADIUS_PX_MIN,
  canvasSizeWithScreenMinimum,
  screenPxToCanvasUnits,
} from '@/constants/canvasConstants'

type SelectionBounds = { x: number; y: number; width: number; height: number }

type FrameDragHandlers = {
  onSelectionFrameDragStart?: () => void
  onSelectionFrameDragMove?: (delta: Point) => void
  onSelectionFrameDragEnd?: (expectedDeltaInPlanSpace: Point) => void
}

/** Yellow is the selection colour across the editor. */
const FRAME_ACCENT = '#facc15'
const FRAME_FILL_IDLE = 'rgba(250, 204, 21, 0.06)'
const FRAME_FILL_ACTIVE = 'rgba(250, 204, 21, 0.13)'
const GRIP_ICON = '#1e293b'
/** Below this on-screen size the move grip would cover the selection itself. */
const GRIP_MIN_FRAME_SCREEN_PX = 56

export function PlanMultiSelectFrame({
  canDrag,
  effectivePlanZoom,
  getSelectionBounds,
  frameDragHandlers,
}: {
  canDrag: boolean
  effectivePlanZoom: number
  getSelectionBounds: () => SelectionBounds | null
  frameDragHandlers: FrameDragHandlers
}) {
  const selection = useUIStore((s) => s.selection)
  usePlanDragPositionsMap()
  const [groupPos, setGroupPos] = useState<Point | null>(null)
  const [hovered, setHovered] = useState(false)
  const dragStartRef = useRef<Point>({ x: 0, y: 0 })
  const dragLockPosRef = useRef<Point | null>(null)

  const selectedItemCount = selection.items?.length ?? selection.ids.length
  const onlyTrunkDevices =
    selection.type === 'trunkDevice' &&
    (selection.items?.every((item) => item.type === 'trunkDevice') ?? true)
  if (selectedItemCount <= 1 || onlyTrunkDevices) {
    return null
  }

  const bounds = getSelectionBounds()
  if (!bounds || bounds.width <= 0 || bounds.height <= 0) {
    return null
  }

  const canDragFrame =
    canDrag &&
    !!(
      frameDragHandlers.onSelectionFrameDragStart &&
      frameDragHandlers.onSelectionFrameDragMove &&
      frameDragHandlers.onSelectionFrameDragEnd
    )

  const dragging = groupPos !== null
  const active = canDragFrame && (hovered || dragging)
  const zoom = Number.isFinite(effectivePlanZoom) && effectivePlanZoom > 0 ? effectivePlanZoom : 1
  /** Constant on-screen size, independent of plan zoom. */
  const px = (screen: number) => screenPxToCanvasUnits(zoom, screen, screen * 0.5, screen * 2)

  const groupPosition = groupPos ?? { x: bounds.x, y: bounds.y }
  const frameW = canvasSizeWithScreenMinimum(zoom, bounds.width)
  const frameH = canvasSizeWithScreenMinimum(zoom, bounds.height)
  const left = -(frameW - bounds.width) / 2
  const top = -(frameH - bounds.height) / 2
  const right = left + frameW
  const bottom = top + frameH
  const centerX = bounds.width / 2
  const centerY = bounds.height / 2

  const outlineWidth = px(active ? 1.5 : 1)
  const cornerWidth = px(3)
  const cornerLength = Math.min(px(12), frameW / 3, frameH / 3)
  const cornerRadius = screenPxToCanvasUnits(
    zoom,
    SELECTION_OUTLINE_CORNER_RADIUS_PX,
    SELECTION_OUTLINE_CORNER_RADIUS_PX_MIN,
    SELECTION_OUTLINE_CORNER_RADIUS_PX_MAX,
  )
  const corners: number[][] = [
    [left, top + cornerLength, left, top, left + cornerLength, top],
    [right - cornerLength, top, right, top, right, top + cornerLength],
    [right, bottom - cornerLength, right, bottom, right - cornerLength, bottom],
    [left + cornerLength, bottom, left, bottom, left, bottom - cornerLength],
  ]

  const showGrip =
    canDragFrame && Math.min(frameW, frameH) * zoom >= GRIP_MIN_FRAME_SCREEN_PX
  const gripRadius = px(active ? 13 : 11)
  const arrowHalf = px(active ? 7 : 6)
  const arrowHead = px(3.5)

  return (
    <Group
      key="multi-select-frame"
      name={canDragFrame ? CANVAS_MOVE_TARGET_NAME : undefined}
      x={groupPosition.x}
      y={groupPosition.y}
      listening={canDragFrame}
      draggable={canDragFrame}
      onMouseEnter={canDragFrame ? () => setHovered(true) : undefined}
      onMouseLeave={canDragFrame ? () => setHovered(false) : undefined}
      dragBoundFunc={
        canDragFrame
          ? (pos: Point) => {
              const lock = dragLockPosRef.current
              if (lock) return lock
              return pos
            }
          : undefined
      }
      onMouseDown={
        canDragFrame
          ? (e: { evt: MouseEvent; target: { x: () => number; y: () => number; stopDrag: () => void } }) => {
              if (e.evt.button != null && e.evt.button !== 0) {
                dragLockPosRef.current = { x: e.target.x(), y: e.target.y() }
                e.target.stopDrag()
              } else {
                dragLockPosRef.current = null
              }
            }
          : undefined
      }
      onDragStart={
        canDragFrame
          ? (_e: {
              target: { getStage: () => { getPointerPosition: () => Point | null } | null }
            }) => {
              if (dragLockPosRef.current) return
              dragStartRef.current = { x: bounds.x, y: bounds.y }
              setGroupPos({ x: bounds.x, y: bounds.y })
              frameDragHandlers.onSelectionFrameDragStart!()
            }
          : undefined
      }
      onDragMove={
        canDragFrame
          ? (e: { target: { x: () => number; y: () => number } }) => {
              if (dragLockPosRef.current) return
              const x = e.target.x()
              const y = e.target.y()
              setGroupPos({ x, y })
              const start = dragStartRef.current
              frameDragHandlers.onSelectionFrameDragMove!({
                x: x - start.x,
                y: y - start.y,
              })
            }
          : undefined
      }
      onDragEnd={
        canDragFrame
          ? (e: { target: { x: () => number; y: () => number } }) => {
              if (dragLockPosRef.current) {
                dragLockPosRef.current = null
                setGroupPos(null)
                return
              }
              const node = e.target
              const start = dragStartRef.current
              const expectedDeltaInPlanSpace: Point = {
                x: node.x() - start.x,
                y: node.y() - start.y,
              }
              setGroupPos(null)
              frameDragHandlers.onSelectionFrameDragEnd!(expectedDeltaInPlanSpace)
            }
          : undefined
      }
    >
      <Rect
        x={left}
        y={top}
        width={frameW}
        height={frameH}
        fill={active ? FRAME_FILL_ACTIVE : FRAME_FILL_IDLE}
        stroke={FRAME_ACCENT}
        strokeWidth={outlineWidth}
        opacity={active ? 1 : 0.85}
        dash={dragging ? [px(6), px(4)] : undefined}
        cornerRadius={cornerRadius}
        listening={true}
      />
      {corners.map((points, index) => (
        <Line
          key={index}
          points={points}
          stroke={FRAME_ACCENT}
          strokeWidth={cornerWidth}
          lineCap="round"
          lineJoin="round"
          listening={false}
        />
      ))}
      {showGrip && (
        <Group x={centerX} y={centerY} listening={false} opacity={active ? 1 : 0.8}>
          <Circle
            radius={gripRadius}
            fill={FRAME_ACCENT}
            shadowColor="#000000"
            shadowOpacity={0.35}
            shadowBlur={px(6)}
            shadowOffsetY={px(1)}
          />
          {[
            [-arrowHalf, 0, arrowHalf, 0],
            [0, -arrowHalf, 0, arrowHalf],
          ].map((points, index) => (
            <Arrow
              key={index}
              points={points}
              pointerAtBeginning
              pointerLength={arrowHead}
              pointerWidth={arrowHead * 1.6}
              fill={GRIP_ICON}
              stroke={GRIP_ICON}
              strokeWidth={px(1.5)}
              lineCap="round"
              lineJoin="round"
            />
          ))}
        </Group>
      )}
    </Group>
  )
}
