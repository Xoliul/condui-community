import { isSupplyRailBoardDrop } from '@/lib/panel/supplyRailBoardDrop'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import type { ProjectV2 } from '@/types/projectV2'
import { placesConverterOutputDevice } from './converterOutputDevices'
import { previewsDirectTrunkFeederDropByCommand } from './directTrunkFeeder'

/** Drops whose preview must run the real placement command, because it does more than insert. */
export function previewsDropByCommand(project: ProjectV2, symbolId: string, target: DropTarget): boolean {
  return previewsDirectTrunkFeederDropByCommand(project, symbolId, target) ||
    placesConverterOutputDevice(symbolId, target) ||
    isSupplyRailBoardDrop(project, symbolId, target)
}
