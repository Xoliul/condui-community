/**
 * Subtrees fed from an output of a horizontal domotica module (`ProtectionDevice.feedFrom`): a head
 * protection (MCB, RCD or RCBO) and the circuits behind it, drawn above the module output instead of
 * on the board's main bus. The subtree is laid out by the ordinary circuit pipeline as a board of its
 * own (like a supply tap), measured, and moved so its head stands on the output with the output's
 * line acting as its bus. Two phases around the parent panel's own pass:
 *
 *  1. `planFedSubtrees` takes the subtrees out of the panel the parent pass sees (`withoutFedSubtrees`)
 *     and tells the module how many columns each output needs (`fedOutputColumns.ts`), so the
 *     parent's body, ports and envelope are widened before anything is measured.
 *  2. `placeFedSubtrees` runs once the parent's elements exist: it reads the module's port, moves the
 *     subtree there and builds its elements, so frame, tree and hit zones see one finished layout.
 */
import type { Circuit, Endpoint, Installation, Panel, ProtectionDevice } from '@/types/schema'
import type { Point } from '@/types/ui'
import type { ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import { collectFedHeadCircuitIds, isFedChildCircuit, isFedSubtreeProtection, isFedProtection } from '@/lib/eendraad/fedChildCircuit'
import type { BottomUpCircuitLayout, BottomUpLayoutElement } from './bottomUpLayout'
import type { BottomUpPanelLayoutOptions } from './bottomUpPanelLayoutInput'
import type { BranchLayout, TrunkLayout } from './wireSegments'
import { calculatePanelCircuitLayout } from './bottomUpCircuitLayout'
import { placePanelCircuitNotes } from './bottomUpCircuitNotes'
import { buildPanelCircuitElements } from './bottomUpCircuitElements'
import { measureSupplyTapGroups, translateSupplyTapGeometry, type SupplyTapGroup } from './supplyTapLayout'
import { DOMOTICA_HORIZONTAL_COLUMN_WIDTH, isDrawnHorizontalDomotica } from './domoticaHorizontalGeometry'
import { getHorizontalDomoticaModuleGeometry } from './domoticaHorizontalColumns'
import { resetFedOutputColumns, setFedOutputColumns } from './fedOutputColumns'
import type { SupplyTopLabelPlacement } from './supplyTopLabelLayout'
import { DOMOTICA_BRANCH_LEAD } from '@/lib/domoticaLayout'

/**
 * The port of `moduleEndpointId`'s output `outputIndex`, read from finished elements and branches (so from the
 * same coordinates they are in), or null when the module is not drawn horizontal.
 */
export function resolveFedOutputPort(
  elements: readonly BottomUpLayoutElement[],
  branches: readonly BranchLayout[],
  moduleEndpointId: string,
  outputIndex: number
): { x: number; y: number } | null {
  const element = elements.find((candidate) => candidate.id === `endpoint-${moduleEndpointId}`)
  const branch = branches.find((candidate) => candidate.endpoints.some((endpoint) => endpoint.id === moduleEndpointId))
  const module = branch?.endpoints.find((endpoint) => endpoint.id === moduleEndpointId)
  if (!element || !branch || !module || !isDrawnHorizontalDomotica(module, branch.endpoints)) return null
  const port = getHorizontalDomoticaModuleGeometry(module, element.position, branch.endpoints).outputs[outputIndex]
  return port ? { x: port.x, y: port.y } : null
}

/** Where the output line meets a fed head: the end of the module's own output stub. */
export const FED_OUTPUT_LEAD = DOMOTICA_BRANCH_LEAD

/** Clear space kept between the subtree and what stands beside it. */
const FED_COLUMN_MARGIN = 8

/** A fed head with everything the layout needs to draw it. */
export interface FedSubtreeGroup {
  head: ProtectionDevice
  /** The head and the protections grouped behind it (a fed RCD's MCBs), in panel order. */
  protections: ProtectionDevice[]
  circuitIds: ReadonlySet<string>
  parentCircuitId: string
  moduleEndpointId: string
  outputIndex: number
}

/**
 * Where a subtree stands as the layout pass left it. The frame is moved afterwards, so later stages read the
 * port again from the finished elements (`resolveFedOutputPort`) and use only the invariant `shiftX`.
 */
export interface FedSubtreePlacement {
  headProtectionId: string
  circuitIds: string[]
  protectionIds: string[]
  moduleEndpointId: string
  outputIndex: number
  /** The module output port the subtree is fed from. */
  portX: number
  /** Distance the head stands right of the port (invariant under translation). */
  shiftX: number
  /** Where the output line meets the subtree: its y is the subtree's "bus", its x the head's. */
  x: number
  laneY: number
  /** Topmost painted y of the subtree. */
  topY: number
}

interface MeasuredFedGroup {
  group: FedSubtreeGroup
  subPanel: Panel
  pass: ReturnType<typeof calculatePanelCircuitLayout>
  anchorX: number
  /** Painted extent right of the head's x, and left of it. */
  rightExtent: number
  leftExtent: number
  /** Height of the subtree above its head's lane. */
  height: number
  /** How far the head stands right of the port so the subtree's left edge stays inside its own columns. */
  shift: number
  columns: number
}

export interface FedSubtreePlan {
  /** The panel the parent's own pass works on: no fed head, nothing behind one. */
  panel: Panel
  measured: MeasuredFedGroup[]
}

const withoutCache = new WeakMap<Panel, Panel>()

export function getFedSubtreeGroups(panel: Panel): FedSubtreeGroup[] {
  const groups: FedSubtreeGroup[] = []
  for (const head of panel.protections ?? []) {
    if (!isFedProtection(head)) continue
    const circuitIds = collectFedHeadCircuitIds(panel, head)
    const protections = panel.protections.filter(
      (protection) =>
        protection.id === head.id ||
        ((protection.circuits ?? []).length > 0 && (protection.circuits ?? []).every((circuit) => circuitIds.has(circuit.id)))
    )
    groups.push({
      head,
      protections,
      circuitIds,
      parentCircuitId: head.feedFrom.circuitId,
      moduleEndpointId: head.feedFrom.moduleEndpointId,
      outputIndex: head.feedFrom.outputIndex,
    })
  }
  return groups
}

/** The panel without fed heads, the protections grouped behind them and their circuits. */
export function withoutFedSubtrees(panel: Panel): Panel {
  if (!(panel.protections ?? []).some(isFedProtection)) return panel
  const cached = withoutCache.get(panel)
  if (cached) return cached
  const filtered: Panel = {
    ...panel,
    protections: panel.protections.filter((protection) => !isFedSubtreeProtection(panel, protection)),
    circuits: panel.circuits.filter((circuit) => !isFedChildCircuit(panel, circuit.id)),
  }
  if (Object.isFrozen(panel)) withoutCache.set(panel, filtered)
  return filtered
}

function collectPanelCircuits(panel: Panel): Circuit[] {
  return [...panel.circuits, ...panel.protections.flatMap((protection) => protection.circuits ?? [])]
}

function findModule(circuits: readonly Circuit[], group: FedSubtreeGroup): { circuit: Circuit; module: Endpoint } | null {
  const circuit = circuits.find((candidate) => candidate.id === group.parentCircuitId)
  const module = circuit?.endpoints.find((endpoint) => endpoint.id === group.moduleEndpointId)
  return circuit && module ? { circuit, module } : null
}

function measureGroup(
  input: {
    project: ProjectWithOptionalV2Electrical
    panel: Panel
    manualOverrides?: Map<string, Point>
    installation?: Installation
    rootPanels?: Panel[]
    options: BottomUpPanelLayoutOptions
  },
  group: FedSubtreeGroup
): MeasuredFedGroup {
  const subPanel: Panel = {
    ...input.panel,
    id: `${input.panel.id}--fed-${group.head.id}`,
    isMain: false,
    protections: group.protections,
    circuits: [],
    subPanels: [],
    busSections: undefined,
  }
  const pass = calculatePanelCircuitLayout({
    project: input.project,
    panel: subPanel,
    manualOverrides: input.manualOverrides,
    parentMcbInfo: null,
    installation: input.installation,
    rootPanels: input.rootPanels,
    options: { ...input.options, frameRole: 'panel', feedOutput: false, drawsSupplyAssembly: false, supplyEndpointKind: undefined },
  })
  const tapGroup: SupplyTapGroup = {
    id: group.head.id,
    kind: 'protection',
    anchor: { leg: 'grid-run' },
    circuitIds: group.circuitIds,
    protectionId: group.head.id,
  }
  const [measure] = measureSupplyTapGroups([tapGroup], pass.circuitLayouts, pass.trunks, pass.branches, pass.mainBusY)
  // `measureSupplyTapGroups` reports canonical (mirrored) extents: its `left` is the painted right side.
  const rightExtent = measure!.left
  const leftExtent = measure!.right
  const half = DOMOTICA_HORIZONTAL_COLUMN_WIDTH / 2
  const shift = Math.max(0, leftExtent + FED_COLUMN_MARGIN - half)
  const columns = Math.max(1, Math.ceil((half + shift + rightExtent + FED_COLUMN_MARGIN) / DOMOTICA_HORIZONTAL_COLUMN_WIDTH))
  return { group, subPanel, pass, anchorX: measure!.anchorX, rightExtent, leftExtent, height: measure!.height, shift, columns }
}

/**
 * Phase 1. Measures every fed subtree of `panel` and registers the columns each needs on its module
 * output. Returns the panel the parent's own pass has to use (the same object when nothing is fed).
 */
export function planFedSubtrees(
  input: {
    project: ProjectWithOptionalV2Electrical
    panel: Panel
    manualOverrides?: Map<string, Point>
    installation?: Installation
    rootPanels?: Panel[]
    options: BottomUpPanelLayoutOptions
  }
): FedSubtreePlan {
  const groups = getFedSubtreeGroups(input.panel)
  const circuits = collectPanelCircuits(input.panel)
  // Entries left by an earlier run must not outlive their head.
  resetFedOutputColumns(circuits)
  if (groups.length === 0) return { panel: input.panel, measured: [] }
  const panel = withoutFedSubtrees(input.panel)
  const measured = groups.map((group) => measureGroup({ ...input, panel }, group))
  const columnsByModule = new Map<Endpoint, number[]>()
  for (const entry of measured) {
    const found = findModule(circuits, entry.group)
    if (!found) continue
    const columns = columnsByModule.get(found.module) ?? []
    columns[entry.group.outputIndex] = (columns[entry.group.outputIndex] ?? 0) + entry.columns
    columnsByModule.set(found.module, columns)
  }
  for (const [module, columns] of columnsByModule) setFedOutputColumns(module, Array.from(columns, (value) => value ?? 0))
  return { panel, measured }
}

export interface FedSubtreeParts {
  circuitLayouts: BottomUpCircuitLayout[]
  trunks: TrunkLayout[]
  branches: BranchLayout[]
  placements: FedSubtreePlacement[]
  /** Topmost y the subtrees reach (Infinity when none). */
  minY: number
}

/**
 * Phase 2. Moves every measured subtree onto its module output and builds its elements. Call after
 * the parent's elements exist; the parent's finished `branches` give the module's endpoints.
 */
export function placeFedSubtrees(
  plan: FedSubtreePlan,
  input: {
    installation?: Installation
    elements: BottomUpLayoutElement[]
    /** The parent's finished branches (they hold the module's endpoints). */
    branches: readonly BranchLayout[]
    supplyTopLabelPlacements: SupplyTopLabelPlacement[]
    renderedProtectionLabelIds: Set<string>
    circuitNotesLocal: Array<{ circuitId: string; x: number; y: number; label: string; notesOrientation: 'horizontal' | 'vertical'; notesVisible: boolean }>
  }
): FedSubtreeParts {
  const parts: FedSubtreeParts = { circuitLayouts: [], trunks: [], branches: [], placements: [], minY: Number.POSITIVE_INFINITY }
  for (const entry of plan.measured) {
    const { group, pass } = entry
    const port = resolveFedOutputPort(input.elements, input.branches, group.moduleEndpointId, group.outputIndex)
    if (!port) continue
    const headX = port.x + entry.shift
    // The output's own stub (DOMOTICA_BRANCH_LEAD long, drawn by the module) is the wire into the head.
    const laneY = port.y - FED_OUTPUT_LEAD
    translateSupplyTapGeometry(
      { circuitIds: group.circuitIds, protectionId: group.head.id },
      pass,
      headX - entry.anchorX,
      laneY - pass.mainBusY
    )
    const notes = placePanelCircuitNotes({
      installation: input.installation,
      circuitLayouts: pass.circuitLayouts,
      mainBusY: laneY as typeof pass.mainBusY,
      trunks: pass.trunks,
      branches: pass.branches,
      minY: Number.POSITIVE_INFINITY,
      elements: input.elements,
      supplyTopLabelPlacements: input.supplyTopLabelPlacements,
    })
    const built = buildPanelCircuitElements({
      panel: entry.subPanel,
      circuitMap: pass.circuitMap,
      circuitLayouts: pass.circuitLayouts,
      mainBusY: laneY as typeof pass.mainBusY,
      trunks: pass.trunks,
      branches: pass.branches,
      minY: notes.minY,
      elements: input.elements,
      renderedProtectionLabelIds: input.renderedProtectionLabelIds,
      notesPositionMap: notes.notesPositionMap,
      circuitNotesLocal: notes.circuitNotesLocal,
    })
    input.circuitNotesLocal.push(...notes.circuitNotesLocal)
    parts.circuitLayouts.push(...pass.circuitLayouts)
    parts.trunks.push(...pass.trunks)
    parts.branches.push(...pass.branches)
    const topY = Math.min(built.minY, laneY - entry.height)
    parts.minY = Math.min(parts.minY, topY)
    parts.placements.push({
      headProtectionId: group.head.id,
      circuitIds: [...group.circuitIds],
      protectionIds: group.protections.map((protection) => protection.id),
      moduleEndpointId: group.moduleEndpointId,
      outputIndex: group.outputIndex,
      portX: port.x,
      shiftX: entry.shift,
      x: headX,
      laneY,
      topY,
    })
  }
  return parts
}
