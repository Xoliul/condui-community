import { Rect } from 'react-konva'

export function PlacementDebugOutline({
  visible,
  hovered,
  width,
  height,
}: {
  visible: boolean
  hovered: boolean
  width: number
  height: number
}) {
  if (!visible) return null
  return (
    <Rect
      x={-width / 2}
      y={-height / 2}
      width={width}
      height={height}
      fill={hovered ? 'rgba(234, 88, 12, 0.18)' : 'rgba(14, 165, 233, 0.12)'}
      stroke={hovered ? '#ea580c' : '#0ea5e9'}
      strokeWidth={1}
      dash={[4, 3]}
      listening={false}
    />
  )
}
