import type { Endpoint } from '@/types/schema'
import {
  DOMOTICA_BASE_HEIGHT,
  DOMOTICA_MAX_ENDPOINT_OUTPUTS,
  DOMOTICA_MIN_ENDPOINT_OUTPUTS,
} from '@/lib/domoticaLayout'
import { getDomoticaOutputSpan } from '@/lib/layout/domoticaOutputWireLabel'

export const normalizeDomoticaEndpointCount = (value: number | undefined) =>
  Math.max(DOMOTICA_MIN_ENDPOINT_OUTPUTS, Math.min(DOMOTICA_MAX_ENDPOINT_OUTPUTS, Math.trunc(value ?? DOMOTICA_MIN_ENDPOINT_OUTPUTS)))

export function getDomoticaEndpointDisplayHeights(input: {
  endpoint: Endpoint | null | undefined
  endpointCount: number
  resizePreviewCount: number
  layoutHeight?: number
  outputPitch?: number
}) {
  const { endpoint, endpointCount, resizePreviewCount, layoutHeight, outputPitch } = input
  return {
    height: layoutHeight ?? DOMOTICA_BASE_HEIGHT + getDomoticaOutputSpan(endpoint, endpointCount),
    resizePreviewHeight:
      layoutHeight != null && outputPitch != null
        ? Math.max(
            DOMOTICA_BASE_HEIGHT,
            layoutHeight + (resizePreviewCount - endpointCount) * outputPitch,
          )
        : DOMOTICA_BASE_HEIGHT + getDomoticaOutputSpan(endpoint, resizePreviewCount),
  }
}
