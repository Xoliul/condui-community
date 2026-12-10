import { Group, Line } from 'react-konva'
import type { OneWireLinkPreview } from '@/hooks/eendraad/useOneWireLinkPreviewGraph'
import { getPanelDiagramId, type BottomUpLayoutResult } from '@/lib/layout/bottomUpLayout'
import type { LayoutNode, LayoutTree } from '@/lib/layout/layoutTree'
import { getChangedPreviewWireSegments, getPreviewCircuitTranslation, getPreviewPanelTranslation } from '@/lib/layout/eendraadPreviewWires'
import type { WireSegment } from '@/types/schema'
import { DRAG_PREVIEW_DASH, DRAG_PREVIEW_WIRE_WIDTH } from './canvasSymbols'
import { InsertionPreviewChunk } from './InsertionPreviewChunk'

const MOVE_EPSILON = 0.5

function collectEndpointNodes(node: LayoutNode, into = new Map<string, LayoutNode>()): Map<string, LayoutNode> {
  if (node.type === 'endpoint' && node.domainId) into.set(node.domainId, node)
  node.children.forEach((child) => collectEndpointNodes(child, into))
  return into
}

/**
 * The circuit as the link would leave it, drawn like a drop preview: dashed ink for every wire the link changes
 * and a ghost box on every contact it moves. It reads the simulated graph only; hit testing stays on the real
 * drawing, so nothing here listens.
 */
export function OneWireLinkResultPreview({ preview, panelId, diagramId, layout, layoutTree, wireSegments }: {
  preview: OneWireLinkPreview; panelId: string; diagramId: string
  layout: BottomUpLayoutResult | null; layoutTree: LayoutTree | null; wireSegments: WireSegment[]
}) {
  const { graph, linkedEndpointIds } = preview
  if (!graph.affectedPanelIds.includes(panelId)) return null
  const previewPanelLayout = graph.layout.panels.find((panel) => panel.panel.id === panelId && getPanelDiagramId(panel) === diagramId)
  const previewPanelNode = graph.layoutTree.panels.find((panel) => panel.diagramId === diagramId)
  if (!previewPanelLayout || !previewPanelNode) return null
  const currentPanelNode = layoutTree?.panels.find((panel) => panel.diagramId === diagramId)
  const currentPanelLayout = layout?.panels.find((panel) => getPanelDiagramId(panel) === diagramId)
  const circuitIds = new Set(graph.affectedCircuitIds)
  // Pin the simulated circuit to the committed protection stem, as the drop previews do.
  const panelShift = getPreviewPanelTranslation(currentPanelLayout, previewPanelLayout)
  const circuitShift = getPreviewCircuitTranslation(currentPanelNode, previewPanelNode, graph.affectedCircuitIds[0])
  const dx = panelShift.x + circuitShift.x, dy = panelShift.y + circuitShift.y
  const shifted = graph.wireSegments
    .filter((segment) => segment.circuitId && circuitIds.has(segment.circuitId))
    .map((segment) => ({ ...segment, startPoint: { x: segment.startPoint.x + dx, y: segment.startPoint.y + dy }, endPoint: { x: segment.endPoint.x + dx, y: segment.endPoint.y + dy } }))
  const wires = getChangedPreviewWireSegments(shifted, wireSegments, panelId, previewPanelNode, diagramId)
  const before = currentPanelNode ? collectEndpointNodes(currentPanelNode) : new Map<string, LayoutNode>()
  const moved = [...collectEndpointNodes(previewPanelNode)].filter(([id, node]) => {
    const was = before.get(id)
    return linkedEndpointIds.includes(id) || !was || Math.abs(was.bounds.x - (node.bounds.x + dx)) > MOVE_EPSILON || Math.abs(was.bounds.y - (node.bounds.y + dy)) > MOVE_EPSILON
  })
  if (!wires.length && !moved.length) return null
  return (
    <Group name="one-wire-link-result-preview" opacity={0.85} listening={false}>
      {wires.map((wire) => (
        <Line key={`link-preview-wire-${wire.id}`} points={[wire.startPoint.x, wire.startPoint.y, wire.endPoint.x, wire.endPoint.y]}
          stroke="#0284c7" strokeWidth={wire.type === 'trunk' || wire.type === 'mainBus' ? 3 : DRAG_PREVIEW_WIRE_WIDTH}
          dash={DRAG_PREVIEW_DASH} lineCap="round" lineJoin="round" listening={false} />
      ))}
      {moved.map(([id, node]) => {
        const { x, y, width, height } = node.bounds
        const inset = 4, w = Math.max(0, width - inset * 2), h = Math.max(0, height - inset * 2)
        return <InsertionPreviewChunk key={`link-preview-${id}`} name="one-wire-link-preview-symbol" x={x + dx - w / 2} y={y + dy - h / 2} width={w} height={h} />
      })}
    </Group>
  )
}
