/**
 * Boards an installer linked by name only: one board has an empty feeder called after the other board
 * (`Hoofdkast`), and the cable into that other board says where it comes from (`van juniorkast`).
 */
import type { TrikCircuit, TrikPanelBoard } from '@/lib/import/trik/shared'
import { normalizeTrikPanelNameKey, trikBoardNameAliases } from '@/lib/import/trik/shared'

const ORIGIN_LABEL = /^(?:van(?:af|uit)?|uit|from|depuis|du|de)\s+(?:(?:de|het|the|la|le)\s+)?(.+)$/i
const BOARD_WORD = /(?:kast|bord|verdeler|tableau|coffret|board|panel|cabinet)\b/i

const capitalize = (name: string) => name.charAt(0).toUpperCase() + name.slice(1)

/** The board a supply cable into `board` names as its origin (`van juniorkast` → `juniorkast`). */
export function readTrikBoardOriginLabel(board: Element): string | undefined {
  for (let cursor = board.parentElement; cursor; cursor = cursor.parentElement) {
    if (cursor.tagName === 'Verdeelbord' || cursor.tagName === 'StartNode') return undefined
    if (cursor.tagName !== 'Leiding') continue
    for (const attribute of ['VasteLetter', 'NaamKring']) {
      const origin = ORIGIN_LABEL.exec(cursor.getAttribute(attribute)?.trim() ?? '')?.[1]?.trim()
      if (origin && BOARD_WORD.test(origin)) return origin
    }
  }
  return undefined
}

/** A breaker with nothing drawn behind it whose name is a board's: the feeder of a board drawn elsewhere. */
function isOpenBoardFeeder(circuit: TrikCircuit): boolean {
  return circuit.nodes.length === 0 && !circuit.trunkDevices?.length && circuit.childCircuitIds.length === 0 &&
    BOARD_WORD.test(circuit.name?.trim() ?? '')
}

/**
 * Links each board whose cable names its origin to the one open feeder that can supply it, and gives both
 * boards the names the installer wrote when they have none. Anything ambiguous stays unlinked.
 */
export function linkTrikBoardsByCableLabel(
  boards: TrikPanelBoard[],
  originByBoardId: ReadonlyMap<string, string>,
): void {
  const claimed = new Set(boards.flatMap((board) => board.parentCircuitId ?? []))
  for (const board of boards) {
    const origin = originByBoardId.get(board.trikBoardId)
    if (!origin || board.parentBoardId || board.onSupplySpine) continue
    const originKey = normalizeTrikPanelNameKey(origin)
    const others = boards.filter((candidate) => candidate !== board)
    const named = others.filter((candidate) =>
      candidate.name && trikBoardNameAliases(candidate).some((alias) => normalizeTrikPanelNameKey(alias) === originKey))
    const sources = named.length > 0 ? named : others.filter((candidate) => !candidate.explicitName)
    const feeders = sources.flatMap((source) =>
      source.circuits.filter((circuit) => isOpenBoardFeeder(circuit) && !claimed.has(circuit.id)).map((circuit) => ({ source, circuit })))
    const ownKeys = board.name ? trikBoardNameAliases(board).map(normalizeTrikPanelNameKey) : []
    const exact = feeders.filter(({ circuit }) => ownKeys.includes(normalizeTrikPanelNameKey(circuit.name)))
    const matches = exact.length > 0 ? exact : feeders
    if (matches.length !== 1) continue
    const { source, circuit } = matches[0]!
    if (isFedBy(source, board, boards)) continue
    claimed.add(circuit.id)
    board.parentBoardId = source.trikBoardId
    board.parentCircuitId = circuit.id
    if (!source.explicitName) source.name = source.explicitName = capitalize(origin)
    if (!board.explicitName) board.name = board.explicitName = capitalize(circuit.name!.trim())
  }
}

function isFedBy(board: TrikPanelBoard, ancestor: TrikPanelBoard, boards: readonly TrikPanelBoard[]): boolean {
  const seen = new Set<string>()
  for (let cursor: TrikPanelBoard | undefined = board; cursor && !seen.has(cursor.trikBoardId);) {
    if (cursor === ancestor) return true
    seen.add(cursor.trikBoardId)
    const parentId: string | undefined = cursor.parentBoardId
    cursor = parentId ? boards.find((candidate) => candidate.trikBoardId === parentId) : undefined
  }
  return false
}
