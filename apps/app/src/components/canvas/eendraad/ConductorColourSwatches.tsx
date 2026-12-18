import { memo } from 'react'
import { Circle, Group, Text, Wedge } from 'react-konva'
import type { ConductorColourLayout } from '@/lib/wires/conductorColourLayout'

/**
 * Core-colour dots with their codes, like the cores of the junction editor, drawn from {@link ConductorColourLayout}. The dots
 * hold data colours (never theme colours) and the codes are ordinary text, so exports keep
 * both; a two-colour core is split on the diagonal. Not interactive.
 */
export const ConductorColourSwatches = memo(function ConductorColourSwatches({
  layout,
  textColor,
  fontFamily,
  showCodes = true,
  opacity,
}: {
  layout: ConductorColourLayout
  textColor: string
  fontFamily?: string
  showCodes?: boolean
  opacity?: number
}) {
  return (
    <Group name="conductor-colours" opacity={opacity} listening={false}>
      {layout.dots.map((dot, index) => {
        const radius = dot.size / 2
        return (
          <Group key={`dot-${index}`} x={dot.x + radius} y={dot.y + radius} listening={false}>
            <Circle radius={radius} fill={dot.fills[0]} listening={false} />
            {dot.fills[1] && (
              <Wedge radius={radius} angle={180} rotation={-45} fill={dot.fills[1]} listening={false} />
            )}
            <Circle radius={radius} stroke={dot.outline} strokeWidth={0.5} listening={false} />
          </Group>
        )
      })}
      {showCodes &&
        layout.texts.map((text, index) => (
          <Text
            key={`code-${index}`}
            x={text.x}
            y={text.y}
            rotation={text.rotation}
            text={text.text}
            fontSize={text.fontSize}
            fontFamily={fontFamily}
            fill={textColor}
            wrap="none"
            listening={false}
          />
        ))}
    </Group>
  )
})
