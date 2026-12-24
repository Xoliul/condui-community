import { useUIStore } from '@/stores/uiStore'
import { focusSelectionOnCanvas } from '@/lib/ui/focusSelectionOnCanvas'

/** Select a rail in the supply frame, where the feed organization is chosen, and bring it into view. */
export function focusSupplyRail(ownerPanelId: string, railBusSectionId: string): void {
  const selection = {
    type: 'busSection' as const,
    ids: [railBusSectionId],
    busSectionMetadata: {
      panelId: ownerPanelId,
      busSectionId: railBusSectionId,
      surface: 'supply' as const,
    },
  }
  useUIStore.getState().setSelection(selection)
  focusSelectionOnCanvas(selection, { preferredCanvas: 'eendraad' })
}
