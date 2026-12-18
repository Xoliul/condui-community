import { useTranslation } from 'react-i18next'
import { Group } from 'react-konva'
import { openAddMoreDialogForEndpoint } from '@/components/endpoints/AddMoreCountDialog'
import type { Endpoint } from '@/types/schema'
import { MultiplierBadge } from './MultiplierBadge'

export function SocketMultiplierBadge({
  endpoint,
  count,
  x = 0,
  y = 0,
  rotation = 0,
  anchorX = 0,
  anchorY = 0,
  fontFamily,
  fill,
  scale = 1,
}: {
  endpoint: Endpoint
  count: number
  x?: number
  y?: number
  rotation?: number
  anchorX?: number
  anchorY?: number
  fontFamily?: string
  fill: string
  scale?: number
}) {
  const { t } = useTranslation()
  return (
    <Group x={x} y={y} rotation={rotation}>
      <MultiplierBadge
        count={count}
        anchorX={anchorX}
        anchorY={anchorY}
        fontFamily={fontFamily}
        fill={fill}
        scale={scale}
        onActivate={() => openAddMoreDialogForEndpoint(endpoint, t)}
      />
    </Group>
  )
}
