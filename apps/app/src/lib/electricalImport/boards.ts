import { z } from 'zod'
import { electricalImportSchema, type ElectricalImportDocument } from './types'

const supplySchema = electricalImportSchema
  .shape.installation.shape.supply.unwrap()
  .pick({ cable: true, devices: true })
  .strip()

const boardSchema = z.object({
  ref: z.string().trim().min(1),
  name: z.string().trim().min(1).max(200),
  groupRefs: z.array(z.string().trim()),
  circuitRefs: z.array(z.string().trim()),
  supply: z.unknown().optional(),
})

/** One distribution board of a scan that holds several. The first one is the main board and is
 * fed by the document's own `installation.supply`. */
export type ElectricalImportBoard = Omit<z.infer<typeof boardSchema>, 'supply'> & {
  supply?: z.infer<typeof supplySchema>
}

function hasDuplicates(values: string[]): boolean {
  return new Set(values).size !== values.length
}

/** Lenient: anything unusable means "no split", never a failed scan. */
export function parseElectricalImportBoards(value: unknown): ElectricalImportBoard[] | undefined {
  if (!Array.isArray(value)) return undefined
  const parsed = value.map((entry) => boardSchema.safeParse(entry))
  // Without a usable first entry another board would inherit the document's supply.
  if (!parsed[0]?.success) return undefined
  const boards = parsed.flatMap((result): ElectricalImportBoard[] => {
    if (!result.success) return []
    const { supply: rawSupply, ...board } = result.data
    const supply = supplySchema.safeParse(rawSupply)
    return [supply.success ? { ...board, supply: supply.data } : board]
  })
  if (
    boards.length < 2 ||
    hasDuplicates(boards.map((board) => board.ref)) ||
    hasDuplicates(boards.flatMap((board) => [...new Set(board.groupRefs)])) ||
    hasDuplicates(boards.flatMap((board) => [...new Set(board.circuitRefs)]))
  )
    return undefined
  return boards
}

/** The groups and direct circuits of each board. What no board names goes to the first one.
 * Without boards there is a single entry holding the whole panel. */
export function splitImportPanelByBoard(
  document: ElectricalImportDocument,
  boards?: readonly ElectricalImportBoard[]
) {
  const groups = document.panel.groups ?? []
  const circuits = document.panel.circuits ?? []
  if (!boards?.length) return [{ board: undefined, groups, circuits }]
  const boardIndex = (ref: string, key: 'groupRefs' | 'circuitRefs') =>
    Math.max(
      0,
      boards.findIndex((board) => board[key].includes(ref.trim()))
    )
  return boards.map((board, index) => ({
    board,
    groups: groups.filter((group) => boardIndex(group.ref, 'groupRefs') === index),
    circuits: circuits.filter((circuit) => boardIndex(circuit.ref, 'circuitRefs') === index),
  }))
}
