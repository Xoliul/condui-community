import type { SymbolMetadata } from '@/lib/symbols'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import type { LayoutNode, LayoutTree } from './layoutTree'
import { parseCircuitTrunkWire } from './layoutTreeCircuitColumns'
import type { DropZoneHint } from './collectDropZoneHints'

type HintWithSpan = DropZoneHint & { span: number }

interface RiserCableHintDependencies {
  findCircuitInProject: (project: ProjectWithOptionalV2Electrical, circuitId: string) => unknown
  circuitIsTerminalPanelFeeder: (project: ProjectWithOptionalV2Electrical, circuitId: string) => boolean
}

/** Adds meter targets to the AC cable below each manually installed riser converter. */
export function appendRiserCableHints(
  symbol: SymbolMetadata,
  project: ProjectWithOptionalV2Electrical,
  layoutTree: LayoutTree,
  hints: HintWithSpan[],
  dependencies: RiserCableHintDependencies
): void {
  if (symbol.id !== 'energy_meter') return
  const nodes: LayoutNode[] = []
  const visit = (node: LayoutNode) => {
    if (
      node.type === 'wire' &&
      node.hitZone?.type === 'circuit' &&
      (node.id?.startsWith('circuit-stemac-') ||
        node.id?.startsWith('circuit-stem-') ||
        node.id?.startsWith('circuit-shared-'))
    ) nodes.push(node)
    node.children.forEach(visit)
  }
  layoutTree.panels.forEach(visit)
  for (const node of nodes) {
    const wire = parseCircuitTrunkWire(node)
    if (!wire || (wire.kind !== 'shared' && (!wire.manual || (wire.kind !== 'stemAc' && wire.kind !== 'riser')))) continue
    // A riser with its own AC part is hinted there only.
    if (
      wire.kind === 'riser' &&
      nodes.some((other) => {
        if (other === node) return false
        const otherWire = parseCircuitTrunkWire(other)
        return otherWire?.kind === 'stemAc' && otherWire.circuitId === wire.circuitId && otherWire.stem === wire.stem
      })
    ) continue
    if (!dependencies.findCircuitInProject(project, wire.circuitId) || dependencies.circuitIsTerminalPanelFeeder(project, wire.circuitId)) continue
    const { bounds } = node
    hints.push({
      nodeId: node.id,
      x: bounds.x + bounds.width / 2,
      y: bounds.y + bounds.height / 2,
      targetType: 'circuit',
      match: {
        circuitId: wire.circuitId,
        circuitTrunkSegmentIndex: wire.segmentIndex,
        ...(wire.kind === 'stemAc' || wire.stem > 0 ? { branchStem: wire.stem } : {}),
      },
      span: Math.max(bounds.width, bounds.height),
    })
  }
}
