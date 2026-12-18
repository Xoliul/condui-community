import type { SupplyNode } from '@/types/supplyAssembly'

export function replaceAssemblyNodes(
  nodes: SupplyNode[],
  replacedIds: ReadonlySet<string>,
  nextNodes: SupplyNode[]
): SupplyNode[] {
  const nextIds = new Set(nextNodes.map((node) => node.id))
  return [...nodes.filter((node) => !replacedIds.has(node.id) && !nextIds.has(node.id)), ...nextNodes]
}
