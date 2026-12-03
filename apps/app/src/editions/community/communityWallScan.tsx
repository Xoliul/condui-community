/* eslint react-refresh/only-export-components: off -- The build-time stub mirrors the hosted wall scan API. */
import { create } from 'zustand'
import type { WallScanState } from '@/stores/wallScanStore'
import type { recognizedWallsToFloorPlan } from '@/lib/plan/recognizedWalls'

export type { WallScanTarget } from '@/stores/wallScanStore'

/** Community has no scan results, so the shared review layer has nothing to preview. */
export function previewRecognizedWalls(
  _results: WallScanState['results'],
  _target: WallScanState['targets'][number]
): ReturnType<typeof recognizedWallsToFloorPlan> | null {
  return null
}

/** Build-time substitute for Community and hosted builds with wall scans disabled. */
export const useWallScanStore = create<WallScanState>(() => ({
  status: 'idle',
  inputKey: null,
  results: [],
  projectId: null,
  targets: [],
  errorKey: null,
  start: () => {},
  attach: () => {},
  keep: async () => {},
  discard: () => {},
}))

export function WallRecognitionToggle() {
  return null
}

export function WallScanBar(props: { isFloorPlanMode?: boolean }) {
  void props
  return null
}

export function WallScanPreviewLayer(props: {
  floorId: string | null
  pxPerMeter: number | null
  zoom: number
  theme: 'light' | 'dark'
}) {
  void props
  return null
}

export function useWallRecognitionAccess() {
  return 'locked' as const
}

export function WallScanToolButton() {
  return null
}
