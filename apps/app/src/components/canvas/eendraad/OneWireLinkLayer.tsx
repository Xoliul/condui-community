/**
 * The one-wire Link tool on the canvas: rings on what can be dragged (contacts, junction boxes,
 * junction panels, terminal strips, a board's direct inverter), a line from the dragged symbol to the cursor, yellow rings on
 * the targets it may link to, and the reason when the target under the cursor is refused. Every
 * frame has its own layer; the drag is shared, so a junction panel can be linked across frames.
 * A tap on a source works too: the line then follows the pointer and a tap on a target links, a tap on the
 * source or on empty canvas cancels. Targets are taken once, when the link starts; nothing is laid out again until the link commits.
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { Circle, Group, Label, Line, Rect, Tag, Text } from 'react-konva'
import type Konva from 'konva'
import type { KonvaEventObject } from 'konva/lib/Node'
import { useTranslation } from 'react-i18next'
import { useCanvasFontFamily } from '@/editions/community/communityHooks'
import { useThemeColors } from '@/lib/theme/hooks'
import type { LayoutNode, LayoutTree } from '@/lib/layout/layoutTree'
import type { BottomUpLayoutResult } from '@/lib/layout/bottomUpLayout'
import { useOneWireLinkPreview } from '@/hooks/eendraad/useOneWireLinkPreviewGraph'
import { OneWireLinkResultPreview } from './OneWireLinkResultPreview'
import { collectLinkSpots, findLinkSpotAt } from '@/lib/eendraad/oneWireLinkSpots'
import { formatIdentityLinkPreview, identityLabel, previewIdentityLink } from '@/lib/eendraad/oneWireLinkInvocations'
import { useProjectStore } from '@/stores/projectStore'
import {
  decidePendingLinkClick,
  findOneWireLinkSpotAt,
  getOneWireLinkDrag,
  getOneWireLinkSources,
  getOneWireLinkTargets,
  linkOneWire,
  registerOneWireLinkHitTester,
  setOneWireLinkDrag,
  useOneWireLinkDrag,
  useOneWireLinkToolActive,
} from '@/handlers/eendraad/oneWireLinkTool'
import type { Point2, WireSegment } from '@/types/schema'

/** Sky blue: something that can be dragged (attention, not selection). */
const SOURCE_COLOR = '#0ea5e9'
const RING_RADIUS = 13

/** The committed drawing of the frame this layer belongs to; the result preview is laid against it. */
export interface OneWireLinkScene {
  layout: BottomUpLayoutResult | null
  layoutTree: LayoutTree | null
  wireSegments: WireSegment[]
  panelId: string
  diagramId: string
}

export function OneWireLinkLayer({ panelNode, canEdit, scene }: { panelNode: LayoutNode; canEdit: boolean; scene: OneWireLinkScene }) {
  const active = useOneWireLinkToolActive()
  if (!active || !canEdit) return null
  return <OneWireLinkArtwork panelNode={panelNode} scene={scene} />
}

function OneWireLinkArtwork({ panelNode, scene }: { panelNode: LayoutNode; scene: OneWireLinkScene }) {
  const { t } = useTranslation()
  const colors = useThemeColors()
  const fontFamily = useCanvasFontFamily()
  const project = useProjectStore((state) => state.currentProject)
  const spots = useMemo(() => collectLinkSpots(panelNode), [panelNode])
  const sources = useMemo(() => getOneWireLinkSources(project), [project])
  const drag = useOneWireLinkDrag()
  const group = useRef<Konva.Group>(null)
  // The line and the refusal live in the layer the drag started from, in its own coordinates.
  const [pointer, setCursorPoint] = useState<Point2 | null>(null)
  const cursor = drag ? pointer : null
  const pointerDown = useRef<Point2 | null>(null)

  useEffect(() => registerOneWireLinkHitTester((stagePoint, exclude) => {
    const node = group.current
    if (!node) return null
    const local = node.getAbsoluteTransform().copy().invert().point(stagePoint)
    return findLinkSpotAt(spots, local, exclude)
  }), [spots])

  const linkLabels = {
    parallel: t('oneWireLink.linked', 'Put in parallel'),
    identity: t('oneWireLink.linkedIdentity', 'Linked as one'),
    changeover: t('oneWireLink.linkedChangeover', 'Changeover added'),
  }

  // A tapped source: the dashed line follows the pointer until the next tap.
  const clickPending = drag?.mode === 'click'
  const clickSourceId = clickPending && cursor ? drag.sourceId : null
  useEffect(() => {
    const node = group.current
    const stage = node?.getStage()
    if (!node || !stage || !clickSourceId) return
    const follow = () => {
      const stagePoint = stage.getPointerPosition()
      const current = getOneWireLinkDrag()
      if (!stagePoint || !current || current.mode !== 'click') return
      setCursorPoint(node.getAbsoluteTransform().copy().invert().point(stagePoint))
      const overId = findOneWireLinkSpotAt(stagePoint, current.sourceId)
      if (current.overId !== overId) setOneWireLinkDrag({ ...current, overId })
    }
    stage.on('mousemove.onewirelink touchmove.onewirelink', follow)
    return () => { stage.off('mousemove.onewirelink touchmove.onewirelink') }
  }, [clickSourceId])

  /** A tap while a link is pending, resolved on the pointer position so a target in another frame works. */
  const resolvePendingClick = (stagePoint: Point2 | null | undefined) => {
    const pending = getOneWireLinkDrag()
    if (!pending) return
    const decision = decidePendingLinkClick(pending, stagePoint ? findOneWireLinkSpotAt(stagePoint, '') : null)
    if (decision.action === 'keep') return
    setOneWireLinkDrag(null)
    setCursorPoint(null)
    if (decision.action === 'commit') linkOneWire(project, pending.sourceId, decision.targetId, linkLabels)
  }
  const isRealTap = (stagePoint: Point2 | null | undefined) => {
    const down = pointerDown.current
    pointerDown.current = null
    return !down || !stagePoint || Math.hypot(stagePoint.x - down.x, stagePoint.y - down.y) < 6
  }

  const setStageCursor = (event: KonvaEventObject<Event>, style: string) => {
    const stage = event.target.getStage()
    if (stage) stage.container().style.cursor = style
  }

  const handleTap = (event: KonvaEventObject<Event>, spot: { id: string; point: Point2 }) => {
    event.cancelBubble = true
    const stagePoint = event.target.getStage()?.getPointerPosition()
    if (getOneWireLinkDrag()) { resolvePendingClick(stagePoint); return }
    // Nothing pending: the tap picks this source up.
    setCursorPoint(spot.point)
    setOneWireLinkDrag({ sourceId: spot.id, targets: getOneWireLinkTargets(project, spot.id), overId: null, mode: 'click' })
  }

  const over = drag?.overId ? drag.targets.get(drag.overId) : undefined
  // A valid parallel link shows its result instead of the target ring. The result is simulated once per hovered
  // target and only drawn; hit testing above keeps reading the real drawing, so the target cannot flicker.
  const resultPreview = useOneWireLinkPreview(over?.ok ? drag?.sourceId : null, over?.ok ? drag?.overId : null, scene.layout)
  const previewedId = resultPreview ? drag?.overId : null
  const source = drag && cursor ? spots.find((spot) => spot.id === drag.sourceId) : undefined
  // A junction box, panel or strip shows its name at the source and at each target; the hovered one shows the result.
  const identities = useMemo(() => {
    if (!project || !drag) return null
    const targetNames = new Map<string, string>()
    let sourceName: string | undefined
    for (const [id, check] of drag.targets) {
      if (!check.ok) continue
      const preview = previewIdentityLink(project, drag.sourceId, id)
      if (!preview) continue
      targetNames.set(id, identityLabel(preview.targetIdentity))
      sourceName = identityLabel(preview.sourceIdentity)
    }
    return sourceName === undefined ? null : { sourceName, targetNames }
  }, [project, drag])
  const overPreview = project && drag?.overId && over?.ok ? previewIdentityLink(project, drag.sourceId, drag.overId) : undefined
  const refusal = over && !over.ok ? t(`oneWireLink.refusal.${over.code}`, { defaultValue: t('oneWireLink.refusal.default', 'Cannot link here') }) : null

  return (
    <Group ref={group} name="one-wire-link-tool">
      {drag
        ? spots.filter((spot) => drag.targets.get(spot.id)?.ok && spot.id !== previewedId).map((spot, index) => spot.segment ? (
            <Line key={`target-line-${spot.id}-${index}`} points={[spot.segment.from.x, spot.segment.from.y, spot.segment.to.x, spot.segment.to.y]}
              stroke={colors.selectionColor} strokeWidth={drag.overId === spot.id ? 5 : 3} opacity={drag.overId === spot.id ? 0.85 : 0.45}
              lineCap="round" listening={false} />
          ) : (
            <Circle key={`target-${spot.id}`} x={spot.point.x} y={spot.point.y} radius={RING_RADIUS}
              stroke={colors.selectionColor} strokeWidth={drag.overId === spot.id ? 2.4 : 1.4} listening={false} />
          ))
        : spots.filter((spot) => sources.has(spot.id)).map((spot) => (
            <Circle key={`source-${spot.id}`} x={spot.point.x} y={spot.point.y} radius={RING_RADIUS}
              stroke={SOURCE_COLOR} strokeWidth={1.2} dash={[3, 2]} listening={false} />
          ))}
      {resultPreview ? (
        <OneWireLinkResultPreview preview={resultPreview} panelId={scene.panelId} diagramId={scene.diagramId}
          layout={scene.layout} layoutTree={scene.layoutTree} wireSegments={scene.wireSegments} />
      ) : null}
      {source && cursor ? (
        <Line points={[source.point.x, source.point.y, cursor.x, cursor.y]}
          stroke={over?.ok ? colors.selectionColor : SOURCE_COLOR} strokeWidth={1.4} dash={[5, 3]} listening={false} />
      ) : null}
      {identities ? spots.filter((spot) => !spot.segment && (spot.id === drag?.sourceId || identities.targetNames.has(spot.id))).map((spot) => (
        <IdentityTag key={`identity-${spot.id}`} x={spot.point.x + RING_RADIUS + 3} y={spot.point.y - RING_RADIUS}
          text={spot.id === drag?.sourceId ? identities.sourceName : identities.targetNames.get(spot.id)!}
          fontFamily={fontFamily} fill={spot.id === drag?.sourceId ? SOURCE_COLOR : '#374151'} />
      )) : null}
      {overPreview && drag?.overId ? spots.filter((spot) => !spot.segment && spot.id === drag.overId).map((spot) => (
        <IdentityTag key={`identity-result-${spot.id}`} x={spot.point.x + RING_RADIUS + 3} y={spot.point.y + 2}
          text={formatIdentityLinkPreview(overPreview)} fontFamily={fontFamily} fill="#374151" />
      )) : null}
      {source && cursor && refusal ? (
        <Label x={cursor.x + 10} y={cursor.y + 10} listening={false}>
          <Tag fill="#ffffff" stroke="#d1d5db" strokeWidth={0.6} cornerRadius={3} />
          <Text text={refusal} fontSize={9} fontFamily={fontFamily} fill="#374151" padding={4} />
        </Label>
      ) : null}
      {clickPending ? (
        // Catches taps anywhere so they never select or move what lies under the link in progress.
        <Rect name="one-wire-link-catcher" x={-50000} y={-50000} width={100000} height={100000} fill="transparent"
          onMouseDown={(event) => { pointerDown.current = event.target.getStage()?.getPointerPosition() ?? null }}
          onTouchStart={(event) => { pointerDown.current = event.target.getStage()?.getPointerPosition() ?? null }}
          onClick={(event) => {
            event.cancelBubble = true
            const stagePoint = event.target.getStage()?.getPointerPosition()
            if (isRealTap(stagePoint)) resolvePendingClick(stagePoint)
          }}
          onTap={(event) => {
            event.cancelBubble = true
            const stagePoint = event.target.getStage()?.getPointerPosition()
            if (isRealTap(stagePoint)) resolvePendingClick(stagePoint)
          }} />
      ) : null}
      {spots.filter((spot) => sources.has(spot.id)).map((spot) => (
        <Circle
          key={`handle-${spot.id}`}
          name="one-wire-link-handle"
          id={`one-wire-link-${spot.id}`}
          x={spot.point.x}
          y={spot.point.y}
          radius={RING_RADIUS}
          fill="transparent"
          draggable
          onMouseEnter={(event) => setStageCursor(event, 'grab')}
          onMouseLeave={(event) => setStageCursor(event, '')}
          onMouseDown={(event) => { event.cancelBubble = true }}
          onClick={(event) => handleTap(event, spot)}
          onTap={(event) => handleTap(event, spot)}
          onDragStart={(event) => {
            event.cancelBubble = true
            setCursorPoint(spot.point)
            setOneWireLinkDrag({ sourceId: spot.id, targets: getOneWireLinkTargets(project, spot.id), overId: null, mode: 'drag' })
          }}
          onDragMove={(event) => {
            event.cancelBubble = true
            setCursorPoint(event.target.position())
            const overId = findOneWireLinkSpotAt(event.target.getAbsolutePosition(), spot.id)
            if (drag && drag.overId !== overId) setOneWireLinkDrag({ ...drag, overId })
          }}
          onDragEnd={(event) => {
            event.cancelBubble = true
            const targetId = findOneWireLinkSpotAt(event.target.getAbsolutePosition(), spot.id)
            event.target.position(spot.point)
            const allowed = targetId ? drag?.targets.get(targetId)?.ok : false
            setOneWireLinkDrag(null)
            setCursorPoint(null)
            setStageCursor(event, '')
            if (targetId && allowed) linkOneWire(project, spot.id, targetId, linkLabels)
          }}
        />
      ))}
    </Group>
  )
}

/** A small identity label on the canvas; the text is data (a name like JB1), not a translated string. */
function IdentityTag({ x, y, text, fontFamily, fill }: { x: number; y: number; text: string; fontFamily: string; fill: string }) {
  return (
    <Label x={x} y={y} listening={false}>
      <Tag fill="#ffffff" stroke="#d1d5db" strokeWidth={0.6} cornerRadius={3} />
      <Text text={text} fontSize={9} fontFamily={fontFamily} fill={fill} padding={3} />
    </Label>
  )
}
