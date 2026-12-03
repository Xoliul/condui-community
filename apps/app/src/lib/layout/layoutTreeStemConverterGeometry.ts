import { getConverterStem, getStemConverters } from '@/lib/eendraad/stemConverters'
import type { Circuit } from '@/types/schema'

/** Bottom edge of each riser converter symbol, by stem (the cable below it is AC). */
export function getStemConverterBottomY(
  circuit: Circuit,
  elements: readonly { trunkDeviceId?: string; position: { y: number } }[],
  symbolSize: number
): Map<number, number> {
  const result = new Map<number, number>()
  for (const device of getStemConverters(circuit)) {
    const element = elements.find((candidate) => candidate.trunkDeviceId === device.id)
    if (element) result.set(getConverterStem(device), element.position.y + symbolSize / 2)
  }
  return result
}
