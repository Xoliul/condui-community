import { memo, useEffect, useRef } from 'react'
import Konva from 'konva'
import { Circle, Group, Line } from 'react-konva'
import { REFUSED_PLAN_DROP_FLASH_MS } from '@/lib/plan/planLibraryDropFeedback'

const REFUSED_COLOR = '#dc2626'
const RADIUS_PX = 14

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
}

/**
 * Red circle with a cross: "not allowed here". `flash` fades it out over the flash duration
 * (no scaling or fading under reduced motion, the owner removes it); otherwise it stays, e.g.
 * under a dragged symbol.
 */
export const PlanDropRefusedMark = memo(function PlanDropRefusedMark({
  x,
  y,
  zoom,
  flash = false,
}: {
  x: number
  y: number
  zoom: number
  flash?: boolean
}) {
  const ref = useRef<Konva.Group>(null)
  useEffect(() => {
    const node = ref.current
    if (!flash || !node || prefersReducedMotion()) return
    node.opacity(1)
    node.scale({ x: 0.8, y: 0.8 })
    const tween = new Konva.Tween({
      node,
      opacity: 0,
      scaleX: 1.25,
      scaleY: 1.25,
      duration: REFUSED_PLAN_DROP_FLASH_MS / 1000,
      easing: Konva.Easings.EaseIn,
    })
    tween.play()
    return () => tween.destroy()
  }, [flash])

  const safeZoom = Math.max(zoom, 0.0001)
  const r = RADIUS_PX / safeZoom
  const arm = r * 0.5
  const stroke = 2.5 / safeZoom
  return (
    <Group ref={ref} x={x} y={y} listening={false}>
      <Circle radius={r} fill="rgba(220,38,38,0.18)" stroke={REFUSED_COLOR} strokeWidth={stroke} />
      <Line points={[-arm, -arm, arm, arm]} stroke={REFUSED_COLOR} strokeWidth={stroke} lineCap="round" />
      <Line points={[-arm, arm, arm, -arm]} stroke={REFUSED_COLOR} strokeWidth={stroke} lineCap="round" />
    </Group>
  )
})
