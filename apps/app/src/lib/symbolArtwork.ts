import type { Endpoint, ProtectionDevice } from '@/types/schema'
import {
  getFixedApplianceSymbolPath,
  getSwitchSymbolPaths,
  getSymbolById,
  LIGHT_POINT_OVERLAY_PATHS,
  LIGHT_SPOT_OVERLAY_PATHS,
  RELAY_OVERLAY_PATHS,
  SMOKE_DETECTOR_OVERLAY_PATHS,
  SOCKET_OVERLAY_PATHS,
} from '@/lib/symbols'
import { getSurgeProtectionSymbolPath } from '@/lib/surgeProtectionSymbol'

/** The settings of a device that change how its symbol is drawn. */
export type SymbolArtworkProps = Partial<
  Pick<
    Endpoint,
    | 'relayProps'
    | 'switchProps'
    | 'motionDetectorProps'
    | 'lightPointProps'
    | 'lightSpotProps'
    | 'lightFluorescentProps'
    | 'fixedApplianceProps'
    | 'smokeDetectorProps'
    | 'socketProps'
  > &
    Pick<ProtectionDevice, 'surgeProtectionKind'>
>

/** Catalog assets and extra lines, centred on 0,0 at the drawing's native 20px symbol size. */
export interface SymbolArtwork {
  paths: string[]
  lines: number[][]
  waterproof: boolean
  /** Sockets side by side in one outlet, when more than one. */
  socketCount?: number
}

export function getSymbolArtwork(
  symbolId: string,
  props: SymbolArtworkProps = {},
  plan = false
): SymbolArtwork | null {
  const symbol = getSymbolById(symbolId)
  if (!symbol) return null
  let paths = [symbol.svgPath]
  if (symbolId === 'spd') paths = [getSurgeProtectionSymbolPath(props.surgeProtectionKind)]
  else if (symbolId === 'relay')
    paths = [
      '/symbols/switches/relay.svg',
      RELAY_OVERLAY_PATHS[props.relayProps?.control ?? 'standard'],
    ]
  else if (symbolId === 'smoke_detector')
    paths = [
      '/symbols/switches/smoke_detector_base.svg',
      SMOKE_DETECTOR_OVERLAY_PATHS[props.smokeDetectorProps?.type ?? 'smoke'],
    ]
  else if (symbol.category === 'switches') {
    const { basePath, overlayPath } = getSwitchSymbolPaths(
      symbolId,
      props.motionDetectorProps?.type
        ? { ...props.switchProps, motionDetectorType: props.motionDetectorProps.type }
        : props.switchProps
    )
    paths = overlayPath ? [basePath, overlayPath] : [basePath]
  } else if (symbolId === 'light_point') {
    if (props.lightPointProps?.safety) paths.push(LIGHT_POINT_OVERLAY_PATHS.safety)
    if (props.lightPointProps?.decentral) paths.push(LIGHT_POINT_OVERLAY_PATHS.decentral)
  } else if (
    symbolId === 'light_spot' &&
    props.lightSpotProps?.beamType &&
    props.lightSpotProps.beamType !== 'none'
  ) {
    paths.push(LIGHT_SPOT_OVERLAY_PATHS[props.lightSpotProps.beamType])
  } else
    paths = [getFixedApplianceSymbolPath(symbolId, props.fixedApplianceProps) ?? symbol.svgPath]
  if (props.socketProps?.switchOverlay) paths.push(SOCKET_OVERLAY_PATHS.switchOverlay)
  if (props.socketProps?.switchOverlayLock) paths.push(SOCKET_OVERLAY_PATHS.switchOverlayLock)
  const lines: number[][] = []
  if (!plan && props.lightPointProps?.onWall) lines.push([12, -11, 12, 11])
  if (symbolId === 'light_fluorescent') {
    // The catalog drawing has no tubes of its own; one is the default, as on the one-wire.
    const tubes = props.lightFluorescentProps?.tubeCount ?? 1
    for (const y of tubes === 1 ? [0] : tubes === 2 ? [-2, 2] : [-2.5, 0, 2.5])
      lines.push([-9.5, y, 9.5, y])
  }
  const socketCount = props.socketProps?.socketCount ?? 1
  return {
    paths,
    lines,
    waterproof: props.socketProps?.waterproof === true,
    ...(socketCount > 1 ? { socketCount } : {}),
  }
}
