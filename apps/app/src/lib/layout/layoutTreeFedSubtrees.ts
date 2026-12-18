/**
 * Layout nodes of the subtrees fed from a module output (`fedSubtreeLayout.ts`). They are built by
 * the board's own RCD/MCB builders, so selection, hit zones and labels are those of a board circuit,
 * but they hang at the module output: each head node carries the y of the output line its wires start
 * from (`fedLaneY`) and the x of the port that line leaves (`fedPortX`), and the main bus skips them.
 */
import type { BottomUpCircuitLayout, BottomUpLayoutElement, BottomUpPanelLayout } from './bottomUpLayout'
import type { LayoutNode } from './layoutTree'
import { FED_OUTPUT_LEAD, resolveFedOutputPort } from './fedSubtreeLayout'

declare module './layoutTree' {
  interface LayoutNode {
    /** Fed subtree head: y of the module output line its wires start from (stands in for the bus). */
    fedLaneY?: number
    /** Fed subtree head: x of the module output port its line leaves (it joins the head's x at `fedLaneY`). */
    fedPortX?: number
  }
}

/** Circuits and protections the main bus must not draw, or null when the frame has no fed subtree. */
export function getFedTreeIds(panelLayout: BottomUpPanelLayout): { circuitIds: Set<string>; protectionIds: Set<string> } | null {
  const placements = panelLayout.fedSubtrees
  if (!placements || placements.length === 0) return null
  return {
    circuitIds: new Set(placements.flatMap((placement) => placement.circuitIds)),
    protectionIds: new Set(placements.flatMap((placement) => placement.protectionIds)),
  }
}

type BuildRcdNode = (panel: BottomUpPanelLayout, element: BottomUpLayoutElement, circuits: BottomUpCircuitLayout[]) => LayoutNode
type BuildMcbNode = (panel: BottomUpPanelLayout, circuit: BottomUpCircuitLayout) => LayoutNode | null

function findNode(nodes: readonly LayoutNode[], id: string): LayoutNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node
    const nested = findNode(node.children, id)
    if (nested) return nested
  }
  return undefined
}

/**
 * Builds one head node per fed subtree (an RCD with its MCBs, or a plain MCB), tags it with its output
 * line and hangs it under the module's node, among the nodes already built for the board's circuits.
 * Under the module and not on the bus, so everything that reads the bus's children (insert slots,
 * bus sections, phase marks) never sees them.
 */
export function attachFedSubtreeNodes(
  panelLayout: BottomUpPanelLayout,
  busChildren: readonly LayoutNode[],
  buildRcdNode: BuildRcdNode,
  buildMcbNode: BuildMcbNode
): void {
  for (const placement of panelLayout.fedSubtrees ?? []) {
    const moduleNode = findNode(busChildren, `endpoint-${placement.moduleEndpointId}`)
    if (!moduleNode) continue
    const ids = new Set(placement.circuitIds)
    const layouts = panelLayout.circuits.filter((layout) => ids.has(layout.circuit.id) && !layout.parentCircuit)
    const byRcd = new Map<string, BottomUpCircuitLayout[]>()
    const direct: BottomUpCircuitLayout[] = []
    for (const layout of layouts) {
      if (!layout.parentRcd) direct.push(layout)
      else byRcd.set(layout.parentRcd.id, [...(byRcd.get(layout.parentRcd.id) ?? []), layout])
    }
    const built: LayoutNode[] = []
    const head = panelLayout.panel.protections.find((protection) => protection.id === placement.headProtectionId)
    if ((head?.type === 'RCD' || head?.type === 'RCBO') && !byRcd.has(head.id)) byRcd.set(head.id, [])
    for (const [rcdId, circuits] of byRcd) {
      const element = panelLayout.elements.find((candidate) => candidate.type === 'rcd' && candidate.protectionId === rcdId)
      if (element) built.push(buildRcdNode(panelLayout, element, circuits))
    }
    for (const layout of direct) {
      const node = buildMcbNode(panelLayout, layout)
      if (node) built.push(node)
    }
    // The frame moved after the layout pass: read the port again from the finished elements.
    const port = resolveFedOutputPort(panelLayout.elements, panelLayout.branches, placement.moduleEndpointId, placement.outputIndex)
    for (const node of built) {
      node.fedLaneY = port ? port.y - FED_OUTPUT_LEAD : placement.laneY
      node.fedPortX = port ? port.x : placement.portX
    }
    moduleNode.children.push(...built)
  }
}

/** The bus's own children followed by the heads of the subtrees fed from modules below it. */
export function withFedSubtreeHeads(busNode: LayoutNode): LayoutNode[] {
  const heads: LayoutNode[] = []
  const visit = (node: LayoutNode) => {
    for (const child of node.children) {
      if (child.fedLaneY != null) heads.push(child)
      else visit(child)
    }
  }
  visit(busNode)
  return heads.length > 0 ? [...busNode.children, ...heads] : busNode.children
}
