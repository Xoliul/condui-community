/** Stamps on a main board's busbar which rail feeds it, and on a supply rail what it feeds. */
import { resolveBusSectionFeedFrom, type BusFeedSources } from '@/lib/panel/busSectionFeed'
import {
  getPrimaryPanelBusSectionId,
  hasExplicitPanelBusSections,
} from '@/lib/panel/panelBusSections'
import type { Panel, WireSegment } from '@/types/schema'

/** `segments` are one frame's bus wires of `panel`. */
export function linkBusSectionFeeds(
  segments: WireSegment[],
  sources: BusFeedSources,
  { panel, isSupplyDiagram }: { panel: Panel; isSupplyDiagram: boolean }
): void {
  if (panel.isMain === false) return
  const buses = segments.filter((segment) => segment.type === 'mainBus' && segment.busSectionId)
  if (!isSupplyDiagram) {
    for (const bus of buses) {
      const feed = resolveBusSectionFeedFrom(sources, panel.id, bus.busSectionId)
      if (feed) {
        bus.feedRail = { panelId: feed.ownerPanelId, busSectionId: feed.railBusSectionId }
      }
    }
    return
  }
  const fed = sources.panels
    .filter((board) => board.isMain !== false)
    .flatMap((board) => {
      const sectionIds = hasExplicitPanelBusSections(board)
        ? (board.busSections ?? []).map((section) => section.id)
        : [getPrimaryPanelBusSectionId(board)]
      return sectionIds.flatMap((busSectionId) => {
        const feed = resolveBusSectionFeedFrom(sources, board.id, busSectionId)
        return feed?.ownerPanelId === panel.id
          ? [{ section: { panelId: board.id, busSectionId }, rail: feed.railBusSectionId }]
          : []
      })
    })
  for (const bus of buses) {
    bus.fedBusSections = fed
      .filter(({ rail }) => rail === bus.busSectionId)
      .map(({ section }) => section)
  }
}
