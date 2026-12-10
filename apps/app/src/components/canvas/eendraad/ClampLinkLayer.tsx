/**
 * Clamp meter coils and their leads, drawn over the cables: a lead hops over the cables it crosses
 * and hides under a domotica module. Clicking a coil or its lead picks that coil; dragging a coil
 * clamps another cable.
 */
import { useState } from 'react'
import { Circle, Group, Line, Shape, Text } from 'react-konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import type { Context } from 'konva/lib/Context'
import { useTranslation } from 'react-i18next'
import { setClampTarget } from '@/handlers/eendraad/setClampTarget'
import { useClampPhaseSystem } from '@/hooks/eendraad/useClampPhaseSystem'
import { useCanvasFontFamily, useIsClampCoilSelected, useSelectedClampCoil, useSetSelection } from '@/editions/community/communityHooks'
import { clampConductorOptions, findClampTargetAt, type CoilPlacement } from '@/lib/eendraad/clampTarget'
import { CLAMP_COIL_RADIUS, routeClampLead, type BuiltClampLink } from '@/lib/layout/clampLinks'
import { clampLeadPieces } from '@/lib/layout/clampLeadArtwork'
import { coilStub, meterStub, type LeadStub } from '@/lib/layout/clampLeadStubs'
import { useThemeColors } from '@/lib/theme/hooks'
import type { Point2, WireSegment } from '@/types/schema'

/** How close, in canvas units, a dragged coil snaps onto a cable. */
const SNAP_DISTANCE = 20
/** The conductor written beside a coil. */
const CONDUCTOR_FONT_SIZE = 7
const CONDUCTOR_WIDTH = 24
const CONDUCTOR_GAP = 2

interface Preview {
  coil: CoilPlacement
  points: Point2[]
}

/** Control point distance of a cubic that follows a quarter circle. */
const QUARTER = 0.5523

/** An ellipse as four curves: the SVG export behind the PDF drops Konva's arc-based ellipses. */
function traceEllipse(context: Context, rx: number, ry: number): void {
  const cx = rx * QUARTER
  const cy = ry * QUARTER
  context.beginPath()
  context.moveTo(rx, 0)
  context.bezierCurveTo(rx, cy, cx, ry, 0, ry)
  context.bezierCurveTo(-cx, ry, -rx, cy, -rx, 0)
  context.bezierCurveTo(-rx, -cy, -cx, -ry, 0, -ry)
  context.bezierCurveTo(cx, -ry, rx, -cy, rx, 0)
  context.closePath()
}

/** A stub with its arrow and the name at its loose end. */
function StubArtwork({ stub, text, color, fontFamily, onSelect }: {
  stub: LeadStub
  text: string
  color: string
  fontFamily: string
  onSelect: (event: KonvaEventObject<Event>) => void
}) {
  return (
    <>
      <Line points={stub.line.flatMap((point) => [point.x, point.y])} stroke={color} strokeWidth={0.9} hitStrokeWidth={8} onClick={onSelect} onTap={onSelect} />
      <Line points={stub.arrow.flatMap((point) => [point.x, point.y])} closed fill={color} stroke={color} strokeWidth={0.5} listening={false} />
      {text && (
        <Text x={stub.text.x} y={stub.text.y} width={stub.text.width} align={stub.text.align} wrap="none" text={text} fontSize={8} fontFamily={fontFamily} fill={color} listening={false} />
      )}
    </>
  )
}

function ClampLinkArtwork({
  link,
  wires,
  canDrag,
  meterStubText,
}: {
  link: BuiltClampLink
  wires: readonly WireSegment[]
  canDrag: boolean
  /** The names of the coils' circuits, written at the meter when its leads are not drawn; set on one link of the meter. */
  meterStubText?: string
}) {
  const { t } = useTranslation()
  const system = useClampPhaseSystem()
  const colors = useThemeColors()
  const fontFamily = useCanvasFontFamily()
  const setSelection = useSetSelection()
  const selected = useIsClampCoilSelected(link.meterKind, link.meterId, link.coilIndex)
  const [preview, setPreview] = useState<Preview | null>(null)
  const { coil, points } = preview ?? link
  const color = selected ? colors.selectionColor : colors.wireColor
  // A lead that is not drawn shows while its meter or coil is picked, and while a coil is dragged.
  const showLead = !link.leadsHidden || selected || preview !== null
  // The meter's own arrow gives way once the meter, or any of its coils, is picked.
  const coilPicked = useSelectedClampCoil(link.meterId) !== undefined
  const showMeterStub = !showLead && !coilPicked && meterStubText !== undefined

  const select = (event: KonvaEventObject<Event>) => {
    event.cancelBubble = true
    setSelection({ type: link.meterKind, ids: [link.meterId], clampCoil: link.coilIndex })
  }

  const snapAt = (position: Point2) =>
    findClampTargetAt(position, wires, link.panelId, SNAP_DISTANCE, [...link.scene.obstacles, ...link.scene.covers])

  const handleDragMove = (event: KonvaEventObject<DragEvent>) => {
    event.cancelBubble = true
    const position = event.target.position()
    const placement: CoilPlacement = snapAt(position)?.placement ?? { point: position, axis: 'vertical' }
    if (preview && preview.coil.point.x === placement.point.x && preview.coil.point.y === placement.point.y) return
    setPreview({ coil: placement, points: routeClampLead(link.scene, link.meterNode, placement).points })
  }

  const handleDragEnd = (event: KonvaEventObject<DragEvent>) => {
    event.cancelBubble = true
    const snapped = snapAt(event.target.position())
    event.target.position(link.coil.point)
    setPreview(null)
    // Dropping beside every cable leaves the coil where it was. The conductor stays when the new cable has it.
    if (!snapped) return
    const conductor = link.conductor && clampConductorOptions(snapped.wire, system).includes(link.conductor) ? link.conductor : undefined
    setClampTarget(link.meterId, { ...snapped.target, ...(conductor ? { conductor } : {}) }, t('endpoints.energyMeter.clampMoved'), link.coilIndex)
  }

  const [first, second] = longestHorizontalRun(points)
  const flat = coil.axis === 'vertical'
  // The conductor is written on the side of the coil the lead does not come from.
  const arrival = points[points.length - 1]
  const conductorText = link.conductor && (flat
    ? arrival && arrival.x > coil.point.x
      ? { x: coil.point.x - CLAMP_COIL_RADIUS.across - CONDUCTOR_GAP - CONDUCTOR_WIDTH, y: coil.point.y - CONDUCTOR_FONT_SIZE / 2, align: 'right' }
      : { x: coil.point.x + CLAMP_COIL_RADIUS.across + CONDUCTOR_GAP, y: coil.point.y - CONDUCTOR_FONT_SIZE / 2, align: 'left' }
    : { x: coil.point.x - CONDUCTOR_WIDTH / 2, align: 'center',
        y: arrival && arrival.y < coil.point.y
          ? coil.point.y + CLAMP_COIL_RADIUS.across + CONDUCTOR_GAP
          : coil.point.y - CLAMP_COIL_RADIUS.across - CONDUCTOR_GAP - CONDUCTOR_FONT_SIZE })

  return (
    <Group name={`clamp-link-${link.meterId}`}>
      {!showLead && coilStub(link.points) && (
        <StubArtwork stub={coilStub(link.points)!} text={link.meterName ?? ''} color={color} fontFamily={fontFamily} onSelect={select} />
      )}
      {showMeterStub && meterStub(link.points) && (
        <StubArtwork stub={meterStub(link.points)!} text={meterStubText!} color={color} fontFamily={fontFamily} onSelect={select} />
      )}
      {showLead && clampLeadPieces(points, link.scene.lines, link.scene.covers).map((piece, index) => (
        <Line
          key={index}
          points={piece.flatMap((point) => [point.x, point.y])}
          stroke={color}
          strokeWidth={selected ? 1.6 : 0.9}
          dash={link.leadsHidden ? [4, 3] : undefined}
          lineJoin="round"
          hitStrokeWidth={8}
          onClick={select}
          onTap={select}
        />
      ))}
      {showLead && link.label && first && second && (
        <Text
          x={(first.x + second.x) / 2 - 40}
          y={first.y - 10}
          width={80}
          align="center"
          wrap="none"
          text={link.label}
          fontSize={8}
          fontFamily={fontFamily}
          fill={color}
          listening={false}
        />
      )}
      {conductorText && (
        <Text
          x={conductorText.x}
          y={conductorText.y}
          width={CONDUCTOR_WIDTH}
          align={conductorText.align}
          wrap="none"
          text={link.conductor === 'DC-' ? 'DC−' : link.conductor}
          fontSize={CONDUCTOR_FONT_SIZE}
          fontFamily={fontFamily}
          fill={color}
          listening={false}
        />
      )}
      <Shape
        name="clamp-coil"
        x={coil.point.x}
        y={coil.point.y}
        sceneFunc={(context, shape) => {
          traceEllipse(context, flat ? CLAMP_COIL_RADIUS.across : CLAMP_COIL_RADIUS.along, flat ? CLAMP_COIL_RADIUS.along : CLAMP_COIL_RADIUS.across)
          context.fillStrokeShape(shape)
        }}
        stroke={color}
        strokeWidth={selected ? 1.6 : 1}
        listening={false}
      />
      <Circle
        name="clamp-coil-handle"
        x={link.coil.point.x}
        y={link.coil.point.y}
        radius={Math.max(CLAMP_COIL_RADIUS.across, 8)}
        fill="transparent"
        draggable={canDrag}
        onClick={select}
        onTap={select}
        onDragStart={select}
        onDragMove={handleDragMove}
        onDragEnd={handleDragEnd}
        onMouseEnter={(event) => {
          const stage = event.target.getStage()
          if (stage && canDrag) stage.container().style.cursor = 'grab'
        }}
        onMouseLeave={(event) => {
          const stage = event.target.getStage()
          if (stage) stage.container().style.cursor = ''
        }}
      />
    </Group>
  )
}

function longestHorizontalRun(points: Point2[]): [Point2?, Point2?] {
  let best: [Point2?, Point2?] = []
  let length = 0
  points.slice(1).forEach((end, index) => {
    const start = points[index]!
    if (start.y === end.y && Math.abs(end.x - start.x) > length) {
      length = Math.abs(end.x - start.x)
      best = [start, end]
    }
  })
  return best
}

export function ClampLinkLayer({
  links,
  wireSegments,
  canDrag,
}: {
  links: BuiltClampLink[]
  wireSegments: WireSegment[]
  canDrag: boolean
}) {
  const { t } = useTranslation()
  // One arrow at a meter lists every circuit its coils are on.
  const meterTexts = new Map<string, { first: BuiltClampLink; names: string[] }>()
  for (const link of links) {
    if (!link.leadsHidden) continue
    const entry = meterTexts.get(link.meterId) ?? { first: link, names: [] }
    const name = link.targetName ?? (link.targetSupply ? t('endpoints.energyMeter.clampLeadSupply') : undefined)
    if (name && !entry.names.includes(name)) entry.names.push(name)
    meterTexts.set(link.meterId, entry)
  }
  return links.map((link) => {
    const grouped = meterTexts.get(link.meterId)
    return (
      <ClampLinkArtwork
        key={`${link.meterId}:${String(link.coilIndex)}`}
        link={link}
        wires={wireSegments}
        canDrag={canDrag}
        meterStubText={grouped?.first === link ? grouped.names.join(', ') : undefined}
      />
    )
  })
}
