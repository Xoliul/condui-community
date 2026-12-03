import type { Selection } from '@/types/ui'

export type MixedCanvasSelectionItem = NonNullable<Selection['items']>[number]

const TYPE_PRIORITY: Partial<Record<Exclude<Selection['type'], null>, number>> = {
  protection: 100,
  endpoint: 50,
  circuit: 25,
  panel: 10,
}

export function getCanvasSelectionItems(selection: Selection): MixedCanvasSelectionItem[] {
  if (selection.items) return selection.items
  if (!selection.type) return []
  return selection.ids.map((id) => ({ id, type: selection.type! }))
}

export function canvasSelectionFromItems(items: readonly MixedCanvasSelectionItem[]): Selection {
  const uniqueItems = [...new Map(items.map((item) => [`${item.type}:${item.id}`, item])).values()]
  if (uniqueItems.length === 0) return { type: null, ids: [] }

  const counts = new Map<MixedCanvasSelectionItem['type'], number>()
  for (const item of uniqueItems) counts.set(item.type, (counts.get(item.type) ?? 0) + 1)
  const type = [...counts.entries()].sort(
    ([a, countA], [b, countB]) =>
      countB - countA || (TYPE_PRIORITY[b] ?? 0) - (TYPE_PRIORITY[a] ?? 0)
  )[0]?.[0]
  if (!type) return { type: null, ids: [] }
  return {
    type,
    ids: [...new Set(uniqueItems.map((item) => item.id))],
    items: uniqueItems,
  }
}

export function toggleCanvasSelectionItem(
  selection: Selection,
  item: MixedCanvasSelectionItem
): Selection {
  const items = getCanvasSelectionItems(selection)
  const found = items.some((candidate) => candidate.type === item.type && candidate.id === item.id)
  return canvasSelectionFromItems(
    found
      ? items.filter((candidate) => candidate.type !== item.type || candidate.id !== item.id)
      : [...items, item]
  )
}

export function getCanvasSelectionIdsOfType(
  selection: Selection,
  type: Exclude<Selection['type'], null>
): string[] {
  return getCanvasSelectionItems(selection)
    .filter((item) => item.type === type)
    .map((item) => item.id)
}

export function hasCanvasSelectionItem(
  selection: Selection,
  item: MixedCanvasSelectionItem
): boolean {
  return getCanvasSelectionItems(selection).some(
    (candidate) => candidate.type === item.type && candidate.id === item.id
  )
}
