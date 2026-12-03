/**
 * Drop slots on an inverter's backup output line without a changeover: one per gap of the series
 * chain, from the inverter outwards. Canonical coordinates, where outwards is towards smaller x.
 */
import { LAYOUT_CONSTANTS } from './bottomUpLayoutConstants'
import type { BottomUpLayoutElement, BottomUpPanelLayout } from './bottomUpLayout'
import { supplyBusRiserHitNode, type SupplyWireHitZone } from './supplyHitZoneGeometry'
import type { LayoutNode } from './layoutTree'

const HIT_PAD = 10

export function buildConverterBackupSlots(
  panelLayout: BottomUpPanelLayout,
  mainBus: BottomUpLayoutElement,
  /** X of the backup section's riser, when this line feeds one. */
  riserX: number | undefined
): LayoutNode[] {
  const backup = panelLayout.supplyConverterBackup
  if (!backup) return []
  const chainXs = panelLayout.elements
    .filter(
      (element) =>
        !!backup.circuitId &&
        element.circuitId === backup.circuitId &&
        (element.type === 'trunkDevice' ||
          (element.type === 'protection' && element.protectionId === backup.protectionId))
    )
    .map((element) => element.position.x)
    .sort((a, b) => b - a)
  // Beyond the last device the line continues to its riser, or to the loads of its circuit. An
  // open end takes a whole device pitch, so its hint stands clear of the last breaker.
  const outerX =
    riserX ??
    (chainXs.length > 0 ? backup.x1 - LAYOUT_CONSTANTS.SUPPLY_DEVICE_SPACING : backup.x1)
  const edges = [backup.x2, ...chainXs, outerX]
  const zone = (index: number): SupplyWireHitZone => ({
    type: 'supplyConverterBackupWire',
    padding: 0,
    supplyFeedScope: 'root',
    supplyPanelId: panelLayout.panel.id,
    supplyInsertIndex: index,
  })
  const slots: LayoutNode[] = []
  edges.slice(1).forEach((left, index) => {
    const right = edges[index]!
    if (right <= left) return
    slots.push({
      id: `supply-direct-converter-backup-slot-${panelLayout.panel.id}${index ? `-${index}` : ''}`,
      type: 'wire',
      bounds: {
        x: left - HIT_PAD,
        y: backup.y - HIT_PAD,
        width: right - left + HIT_PAD * 2,
        height: HIT_PAD * 2,
      },
      hitZone: zone(index),
      children: [],
    })
  })
  const riser =
    riserX != null && mainBus.position
      ? supplyBusRiserHitNode(
          `supply-direct-converter-backup-riser-${panelLayout.panel.id}`,
          riserX,
          { y: mainBus.position.y, height: mainBus.height },
          backup.y,
          { ...zone(chainXs.length), suppressDropHint: true }
        )
      : null
  return [...(riser ? [riser] : []), ...slots]
}
