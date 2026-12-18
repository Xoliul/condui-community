import { readElectricalStructureSnapshot } from '@/lib/electricalStructure/snapshot'
import { peekDrawnEendraadWireSegments } from '@/lib/layout/eendraadDerivedLayout'
import { getProjectElectricalInstallation, getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { selectProjectWireRuns } from '@/lib/projectV2/wireRuns'
import { previewConductorColours } from '@/lib/wires/conductorColourPreview'
import { sharedTrunkAnchors } from '@/lib/wires/editWireRun'
import { secondaryFeederPartnerAnchors } from '@/lib/wires/secondaryFeederRuns'
import { useConductorColourPreviewStore } from '@/stores/conductorColourPreviewStore'
import { useProjectStore } from '@/stores/projectStore'

/** Draws or removes one cable's core colours at once; the edit that stores the choice follows. */
export function previewCoreColours(anchor: string, shown: boolean, sharedGeometryAnchors?: readonly string[]): void {
  const project = useProjectStore.getState().currentProject
  if (!project) return
  useConductorColourPreviewStore.getState().show(previewConductorColours({
    segments: peekDrawnEendraadWireSegments(project),
    // The connections the edit itself switches: a shared stem, and a feeder's end on the other board.
    anchors: [...new Set([
      anchor,
      ...(sharedGeometryAnchors?.includes(anchor)
        ? sharedTrunkAnchors(project, anchor, new Set(sharedGeometryAnchors))
        : []),
      ...secondaryFeederPartnerAnchors(readElectricalStructureSnapshot(project).relationships, anchor),
    ])],
    shown,
    runs: selectProjectWireRuns(project),
    panels: getProjectElectricalPanels(project),
    installation: getProjectElectricalInstallation(project) ?? undefined,
  }))
}
