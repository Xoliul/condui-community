/**
 * Parts inside the one-wire diagram. The diagram is one Konva canvas, so they are found
 * from the named shapes on its stage instead of from DOM elements.
 */
import Konva from 'konva'
import type { HelpTopicId } from './helpTopics'

export interface HelpBox {
  left: number
  top: number
  width: number
  height: number
}

export type HelpPartKind = 'supplyAssembly' | 'board' | 'protection' | 'point' | 'device'

export interface HelpCanvasPart {
  kind: HelpPartKind
  box: HelpBox
  /** Project element the shape draws. */
  elementId?: string
}

/** Attribute the one-wire panel frames carry, since supply frames share their panel's name. */
export const HELP_FRAME_ATTR = 'helpFrameRole'

/** Parts smaller than this on screen are too small to aim at; their frame is picked instead. */
const MIN_PART_SIZE = 6
/** Small parts get at least this much hit area. */
const MIN_HIT_SIZE = 24

const FRAME_KINDS: ReadonlySet<HelpPartKind> = new Set(['supplyAssembly', 'board'])

const contains = (box: HelpBox, x: number, y: number) =>
  x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height

function pad(box: HelpBox): HelpBox {
  const width = Math.max(box.width, MIN_HIT_SIZE)
  const height = Math.max(box.height, MIN_HIT_SIZE)
  return { left: box.left - (width - box.width) / 2, top: box.top - (height - box.height) / 2, width, height }
}

const centreDistance = (box: HelpBox, x: number, y: number) =>
  Math.hypot(box.left + box.width / 2 - x, box.top + box.height / 2 - y)

/** A part under the pointer wins over its frame; between parts, the nearest centre wins. */
export function pickCanvasPart(
  parts: readonly HelpCanvasPart[],
  x: number,
  y: number,
): { topicId: HelpTopicId; box: HelpBox; elementId?: string } | null {
  const frames = parts.filter((part) => FRAME_KINDS.has(part.kind) && contains(part.box, x, y))
  const frame = frames.sort((a, b) => a.box.width * a.box.height - b.box.width * b.box.height)[0]
  const part = parts
    .filter((candidate) => !FRAME_KINDS.has(candidate.kind) && contains(candidate.box, x, y))
    .sort((a, b) => centreDistance(a.box, x, y) - centreDistance(b.box, x, y))[0]
  const hit = part ?? frame
  if (!hit) return null
  const { box, elementId } = hit
  const topicId = hit.kind === 'device' ? (frame?.kind === 'supplyAssembly' ? 'supplyDevice' : 'wireDevice') : hit.kind
  return { topicId, box, ...(elementId && !FRAME_KINDS.has(hit.kind) ? { elementId } : {}) }
}

function partKind(node: Konva.Node): HelpPartKind | null {
  const frameRole = node.getAttr(HELP_FRAME_ATTR) as string | undefined
  if (frameRole) return frameRole === 'supply' ? 'supplyAssembly' : 'board'
  const name = node.name()
  if (name.startsWith('protection-')) return 'protection'
  if (name.startsWith('endpoint-')) return 'point'
  if (name.startsWith('trunkDevice-')) return 'device'
  return null
}

/** Named parts currently visible in the diagram inside `canvasElement`, in client coordinates. */
export function listCanvasParts(canvasElement: Element): HelpCanvasPart[] {
  const bounds = canvasElement.getBoundingClientRect()
  return Konva.stages
    .filter((stage) => canvasElement.contains(stage.container()))
    .flatMap((stage) => {
      const origin = stage.container().getBoundingClientRect()
      return stage.find((node: Konva.Node) => partKind(node) != null).flatMap((node) => {
        const kind = partKind(node)
        if (!kind || !node.isVisible()) return []
        const rect = node.getClientRect()
        const box = { left: origin.left + rect.x, top: origin.top + rect.y, width: rect.width, height: rect.height }
        const onScreen = box.left < bounds.right && box.left + box.width > bounds.left &&
          box.top < bounds.bottom && box.top + box.height > bounds.top
        if (!onScreen || Math.max(box.width, box.height) < MIN_PART_SIZE) return []
        if (FRAME_KINDS.has(kind)) return [{ kind, box }]
        return [{ kind, box: pad(box), elementId: node.name().slice(node.name().indexOf('-') + 1) }]
      })
    })
}
