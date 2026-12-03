import { memo } from 'react'
import { Group } from 'react-konva'
import { useCanvasFontFamily } from '@/hooks/useCanvasFontFamily'
import { useSettingsStore } from '@/stores/settingsStore'
import { getDomoticaOutputProtectionLabelSource } from '@/lib/eendraad/domoticaOutputProtection'
import type { Endpoint } from '@/types/schema'
import { SYMBOL_SIZE, getSecondaryTextColor } from './canvasSymbols'
import { ProtectionOneWireLabels } from './ProtectionOneWireLabels'

interface DomoticaOutputProtectionLabelsProps {
  endpoint: Endpoint
  /** The symbol lies on a horizontal wire (its output chain runs sideways), so its labels go below it. */
  onHorizontalWire: boolean
}

/** Rating, curve and poles of a fuse or breaker on a module output, as on every other protection. */
export const DomoticaOutputProtectionLabels = memo(function DomoticaOutputProtectionLabels({
  endpoint,
  onHorizontalWire,
}: DomoticaOutputProtectionLabelsProps) {
  const fontFamily = useCanvasFontFamily()
  const isDark = useSettingsStore((state) => state.theme?.mode === 'dark')
  return (
    // Outputs are 28 units apart: tuck a label below a sideways symbol up against it, clear of the next wire.
    <Group y={onHorizontalWire ? -9 : 0}>
      <ProtectionOneWireLabels
        source={getDomoticaOutputProtectionLabelSource(endpoint)}
        defaultPosition={onHorizontalWire ? 'bottom' : 'right'}
        textColor={getSecondaryTextColor(isDark)}
        fontFamily={fontFamily}
        fontSize={10}
        symbolSize={SYMBOL_SIZE}
      />
    </Group>
  )
})
