/** The one rule for which main-bus items a dropped grid or backup feed symbol switches. */
import type { DropTarget } from '@/lib/layout/findDropTarget'
import type { LayoutNode, LayoutTree } from '@/lib/layout/layoutTree'
import {
  getProjectElectricalPanels,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'
import type { Panel } from '@/types/schema'
import type { Point } from '@/types/ui'
import { getMainBusOrder } from './mainBusOrder'
import {
  getCircuitBusSectionId,
  getProtectionBusSectionId,
  isBackupLineBusItem,
} from './panelBusSections'
import { getLeftBiasedBusFeedStubX } from './panelBusFeedPreview'
import { findPanelById } from './panelTree'

/** `boundary`: that item to the end. `run`: its contiguous same-feed run. `board`: everything. */
export type PanelBusFeedScope = 'boundary' | 'run' | 'board'

type BusItem = ReturnType<typeof getMainBusOrder>[number]

/** The items on the rail, in drawn order. */
export function getPanelBusFeedItems(panel: Panel): BusItem[] {
  return getMainBusOrder(panel).filter((item) => !isBackupLineBusItem(panel, item))
}

export function getPanelBusItemSectionId(panel: Panel, item: BusItem): string {
  return item.type === 'protection'
    ? getProtectionBusSectionId(
        panel,
        panel.protections.find((candidate) => candidate.id === item.id) ?? {},
      )
    : getCircuitBusSectionId(
        panel,
        panel.circuits.find((candidate) => candidate.id === item.id) ?? {},
      )
}

/** A bus item and everything nested under it: all of them hang on that item's rail. */
export function getPanelBusItemMembers(
  panel: Panel,
  item: BusItem,
): Array<{ busSectionId?: string }> {
  const members = new Set<{ busSectionId?: string }>()
  const visit = (id: string) => {
    const protection = panel.protections.find((candidate) =>
      candidate.id === id || candidate.circuits?.some((circuit) => circuit.id === id))
    const member = protection ?? panel.circuits.find((candidate) => candidate.id === id)
    if (!member || members.has(member)) return
    members.add(member)
    const circuits = protection ? protection.circuits ?? [] : [member as Panel['circuits'][number]]
    for (const circuit of circuits) circuit.subCircuitIds?.forEach(visit)
  }
  visit(item.id)
  return [...members]
}

/**
 * The range (end exclusive) of {@link getPanelBusFeedItems} that switches. `insertIndex` counts in
 * {@link getMainBusOrder}; a boundary past the last item means the run that ends the bus.
 */
export function getPanelBusFeedRange(
  panel: Panel,
  insertIndex: number,
  scope: PanelBusFeedScope = 'boundary',
): { start: number; end: number } {
  const items = getPanelBusFeedItems(panel)
  if (scope === 'board' || items.length === 0) return { start: 0, end: items.length }
  const order = getMainBusOrder(panel)
  const before = items.filter(
    (item) => order.findIndex((entry) => entry.id === item.id) < insertIndex,
  ).length
  if (scope === 'boundary' && before < items.length) return { start: before, end: items.length }
  const index = Math.min(before, items.length - 1)
  const sectionIds = items.map((item) => getPanelBusItemSectionId(panel, item))
  let start = index
  let end = index + 1
  while (start > 0 && sectionIds[start - 1] === sectionIds[index]) start -= 1
  while (end < items.length && sectionIds[end] === sectionIds[index]) end += 1
  return { start, end }
}

/** Half width of the column under a rail that belongs to its feed stub and marker. */
const FEED_STUB_REACH = 30

export interface PanelBusFeedDrop {
  /** The drop as a main-bus target; `mainBusInsertIndex` counts in {@link getMainBusOrder}. */
  target: DropTarget & { mainBusInsertIndex: number; busFeedScope: PanelBusFeedScope }
}

/** The main-bus item that is, or that feeds, a protection or circuit. */
function findBusItemIndex(panel: Panel, order: readonly BusItem[], id: string): number {
  const direct = order.findIndex((item) => item.id === id)
  if (direct >= 0) return direct
  const protection = panel.protections.find((candidate) => candidate.id === id)
  const circuitIds = protection ? (protection.circuits ?? []).map((circuit) => circuit.id) : [id]
  const circuits = [
    ...panel.circuits,
    ...panel.protections.flatMap((candidate) => candidate.circuits ?? []),
  ]
  const owner = panel.protections.find((candidate) =>
    candidate.id !== id && candidate.circuits?.some((circuit) => circuit.id === id))
  if (owner) return findBusItemIndex(panel, order, owner.id)
  const parent = circuits.find((circuit) =>
    circuit.subCircuitIds?.some((child) => circuitIds.includes(child)))
  return parent ? findBusItemIndex(panel, order, parent.id) : -1
}

/** The first drawn item of the rail whose feed stub or marker is under the pointer. */
function findStubRunStart(panelNode: LayoutNode, position: Point): number | undefined {
  const bus = panelNode.children.find((node) => node.type === 'busBar')
  if (!bus || position.y <= bus.bounds.y + bus.bounds.height / 2) return undefined
  const runs: Array<{ start: number; end: number; sectionId?: string; index: number }> = []
  for (const node of bus.children
    .filter((child) => child.id.startsWith('main-bus-segment-'))
    .sort((left, right) => left.bounds.x - right.bounds.x)) {
    const sectionId = node.hitZone?.busSectionId
    const end = node.bounds.x + node.bounds.width
    const previous = runs.at(-1)
    if (previous && previous.sectionId === sectionId && node.bounds.x - previous.end < 0.01) {
      previous.end = end
    } else {
      runs.push({
        start: node.bounds.x,
        end,
        sectionId,
        index: node.hitZone?.mainBusInsertIndex ?? 0,
      })
    }
  }
  return runs.find((run) =>
    Math.abs(position.x - getLeftBiasedBusFeedStubX(run.start, run.end)) <= FEED_STUB_REACH
  )?.index
}

/**
 * Read a bus-feed symbol's drop target on a board that does not draw the supply: between two items
 * it switches from there on, on a feed stub or past the last item the whole run, and anywhere else
 * on the frame (or on an empty board) the whole board.
 */
export function resolvePanelBusFeedDrop(
  project: ProjectWithOptionalV2Electrical | null | undefined,
  tree: LayoutTree | null | undefined,
  target: DropTarget,
  position: Point,
): PanelBusFeedDrop | null {
  if (!project || !tree || !target.panelId) return null
  const panel = findPanelById(getProjectElectricalPanels(project), target.panelId)
  if (!panel || panel.isMain === false) return null
  const order = getMainBusOrder(panel)
  const items = getPanelBusFeedItems(panel)
  const orderIndex = (drawnIndex: number) => {
    const item = items[drawnIndex]
    return item ? order.findIndex((entry) => entry.id === item.id) : order.length
  }
  const drop = (mainBusInsertIndex: number, busFeedScope: PanelBusFeedScope): PanelBusFeedDrop => ({
    target: { ...target, type: 'mainBus', mainBusInsertIndex, busFeedScope },
  })
  if (items.length === 0) return drop(0, 'board')
  const hitId = target.protectionId ?? target.circuitId
  const hitIndex = hitId ? findBusItemIndex(panel, order, hitId) : -1
  if (hitIndex >= 0) return drop(hitIndex, 'boundary')
  if (target.type === 'mainBus' && typeof target.mainBusInsertIndex === 'number') {
    return drop(
      orderIndex(target.mainBusInsertIndex),
      target.mainBusInsertIndex < items.length ? 'boundary' : 'run',
    )
  }
  const panelNode = tree.panels.find((node) =>
    node.domainId === panel.id && (!target.diagramId || node.diagramId === target.diagramId))
  const runStart = panelNode ? findStubRunStart(panelNode, position) : undefined
  return runStart == null
    ? drop(0, 'board')
    : drop(orderIndex(Math.min(runStart, items.length - 1)), 'run')
}

/** A drop of the feed its target already has: still a drop that lands, and selects that rail. */
export function isPanelBusFeedDropUnchanged(
  panel: Panel,
  kind: 'grid' | 'backup',
  insertIndex: number,
  scope: PanelBusFeedScope | undefined,
): boolean {
  if (!panel.busSections?.length) return false
  const sectionId = panel.busSections.find((section) =>
    (section.role === 'backup') === (kind === 'backup'))?.id
  const { start, end } = getPanelBusFeedRange(panel, insertIndex, scope)
  const items = getPanelBusFeedItems(panel).slice(start, end)
  return items.length
    ? items.every((item) => getPanelBusItemSectionId(panel, item) === sectionId)
    : panel.defaultBusSectionId === sectionId
}
