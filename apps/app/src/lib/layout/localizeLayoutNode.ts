import type { LayoutNode } from './layoutTree'

/**
 * A node with every coordinate relative to its own origin. A drawing that only moved then equals
 * its previous version and is reused as it is; one absolute coordinate left in here redraws every
 * circuit to the right of a circuit that got wider.
 */
export function localizeLayoutNode(node: LayoutNode, originX: number, originY: number): LayoutNode {
  return {
    ...node,
    bounds: { ...node.bounds, x: node.bounds.x - originX, y: node.bounds.y - originY },
    connectionAnchor: node.connectionAnchor
      ? {
          x: node.connectionAnchor.x - originX,
          y: node.connectionAnchor.y - originY,
        }
      : undefined,
    nestedChildXs: node.nestedChildXs?.map((x) => x - originX),
    ...(node.branchLayout
      ? {
          branchLayout: {
            ...node.branchLayout,
            trunkX: node.branchLayout.trunkX - originX,
            trunkY: node.branchLayout.trunkY - originY,
            branchX: node.branchLayout.branchX - originX,
            branchY: node.branchLayout.branchY - originY,
          },
        }
      : {}),
    // Metadata callouts are positioned relative to their owning symbol node.
    // The symbol itself is localized by its bounds/position island, so translating
    // the callout here a second time moves the floating card off-canvas.
    visual: node.visual,
    children: node.children.map((child) => localizeLayoutNode(child, originX, originY)),
  }
}
