import { isDraft } from 'immer'
import type { Circuit, Endpoint, Panel, ProtectionDevice } from '@/types/schema'
import type { FedProtectionAnchor } from '@/types/supplySources'
import { getProjectElectricalPanels, type ProjectWithOptionalV2Electrical } from '@/lib/projectV2/electrical'
import { isDrawnHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'

/**
 * Child circuits fed from an output of a horizontal domotica module.
 *
 * Storage (schema 2.9.0): the head protection sits in `panel.protections` of the panel that owns the
 * parent circuit and carries `feedFrom`. Its own `circuits` are the child circuits. A protection
 * behind a fed RCD/RCBO has no `feedFrom` and is a plain board protection that the RCD lists in its
 * `circuits`, exactly as on a board (`findParentRcd`); the head RCD alone carries the link, so there
 * is one source of truth. The parent circuit never mirrors the link.
 */

export type FedProtection = ProtectionDevice & { feedFrom: FedProtectionAnchor }

export type FedPanelSource = readonly Panel[] | ProjectWithOptionalV2Electrical

export interface FedProtectionRef {
  panel: Panel
  protection: FedProtection
}

export interface FedParent {
  parentCircuit: Circuit
  parentPanel: Panel
  moduleEndpoint: Endpoint
  outputIndex: number
  /** The head protection that carries `feedFrom`. */
  protection: FedProtection
}

export interface FedChild {
  panel: Panel
  protection: FedProtection
  /** Circuits the head protection owns, in stored order. */
  circuits: Circuit[]
}

export type FedAnchorProblem =
  | 'circuit_missing'
  | 'module_missing'
  | 'module_not_horizontal'
  | 'output_out_of_range'
  | 'duplicate_output_head'

export type FedAnchorValidation =
  | { ok: true; parentCircuit: Circuit; parentPanel: Panel; moduleEndpoint: Endpoint }
  | { ok: false; problem: FedAnchorProblem }

export function isFedProtection(protection: ProtectionDevice | null | undefined): protection is FedProtection {
  return protection?.feedFrom != null
}

interface FedIndex {
  heads: FedProtectionRef[]
  circuitsById: Map<string, { circuit: Circuit; panel: Panel }>
  parentByChildCircuitId: Map<string, FedProtection>
  headsByOutput: Map<string, FedProtection[]>
}

const EMPTY_INDEX: FedIndex = {
  heads: [],
  circuitsById: new Map(),
  parentByChildCircuitId: new Map(),
  headsByOutput: new Map(),
}

const indexByPanels = new WeakMap<readonly Panel[], FedIndex>()

function resolvePanels(source: FedPanelSource): readonly Panel[] {
  return Array.isArray(source) ? (source as readonly Panel[]) : getProjectElectricalPanels(source as ProjectWithOptionalV2Electrical)
}

/** Only finalized (frozen) panel trees are cached; drafts and plain fixtures can still change in place. */
function isImmutableTree(panels: readonly Panel[]): boolean {
  if (isDraft(panels) || !Object.isFrozen(panels)) return false
  return panels.every(
    (panel) =>
      !isDraft(panel) &&
      Object.isFrozen(panel) &&
      Object.isFrozen(panel.protections) &&
      Object.isFrozen(panel.circuits) &&
      panel.protections.every((protection) => !isDraft(protection) && Object.isFrozen(protection)) &&
      isImmutableTree(panel.subPanels ?? [])
  )
}

function outputKey(anchor: FedProtectionAnchor): string {
  return `${anchor.circuitId}\u0000${anchor.moduleEndpointId}\u0000${anchor.outputIndex}`
}

function walkPanels(panels: readonly Panel[], visit: (panel: Panel) => void): void {
  for (const panel of panels) {
    visit(panel)
    walkPanels(panel.subPanels ?? [], visit)
  }
}

/**
 * Circuits a fed head heads: its own circuits and, behind them, the circuits nested through `subCircuitIds`
 * (the secondary bus of an RCD carrier, or a breaker dropped on a child circuit's wire). Resolved inside the
 * head's panel, like the board resolves them.
 */
export function collectFedHeadCircuitIds(panel: Panel, head: ProtectionDevice): Set<string> {
  const byId = new Map<string, Circuit>()
  for (const circuit of panel.circuits) byId.set(circuit.id, circuit)
  for (const protection of panel.protections) for (const circuit of protection.circuits ?? []) if (!byId.has(circuit.id)) byId.set(circuit.id, circuit)
  const ids = new Set<string>()
  const visit = (circuit: Circuit) => {
    if (ids.has(circuit.id)) return
    ids.add(circuit.id)
    for (const childId of circuit.subCircuitIds ?? []) {
      const child = byId.get(childId)
      if (child) visit(child)
    }
  }
  for (const circuit of head.circuits ?? []) visit(circuit)
  return ids
}

function buildIndex(panels: readonly Panel[]): FedIndex {
  const heads: FedProtectionRef[] = []
  walkPanels(panels, (panel) => {
    for (const protection of panel.protections) {
      if (isFedProtection(protection)) heads.push({ panel, protection })
    }
  })
  if (heads.length === 0) return EMPTY_INDEX

  const circuitsById = new Map<string, { circuit: Circuit; panel: Panel }>()
  walkPanels(panels, (panel) => {
    for (const circuit of panel.circuits) if (!circuitsById.has(circuit.id)) circuitsById.set(circuit.id, { circuit, panel })
    for (const protection of panel.protections) {
      for (const circuit of protection.circuits ?? []) if (!circuitsById.has(circuit.id)) circuitsById.set(circuit.id, { circuit, panel })
    }
  })
  const parentByChildCircuitId = new Map<string, FedProtection>()
  const headsByOutput = new Map<string, FedProtection[]>()
  for (const { panel, protection } of heads) {
    for (const circuitId of collectFedHeadCircuitIds(panel, protection)) {
      if (!parentByChildCircuitId.has(circuitId)) parentByChildCircuitId.set(circuitId, protection)
    }
    const key = outputKey(protection.feedFrom)
    const list = headsByOutput.get(key)
    if (list) list.push(protection)
    else headsByOutput.set(key, [protection])
  }
  return { heads, circuitsById, parentByChildCircuitId, headsByOutput }
}

function getIndex(source: FedPanelSource): FedIndex {
  const panels = resolvePanels(source)
  const cached = indexByPanels.get(panels)
  if (cached) return cached
  const index = buildIndex(panels)
  if (isImmutableTree(panels)) indexByPanels.set(panels, index)
  return index
}

/** Every protection that carries `feedFrom`, with its panel, across the whole panel tree. */
export function getFedProtections(source: FedPanelSource): FedProtectionRef[] {
  return getIndex(source).heads
}

/** Whether any protection of the project is fed from a module output (cheap guard for callers). */
export function hasFedProtections(source: FedPanelSource): boolean {
  return getIndex(source).heads.length > 0
}

/**
 * The module output that feeds `circuitId`, or null when the circuit is an ordinary one. A circuit is
 * a fed child when the fed head protection owns it, directly or as a member of the fed RCD's group.
 * Resolves the circuit and module only; use {@link validateFedAnchor} for output range and layout.
 */
export function feedParentOf(source: FedPanelSource, circuitId: string): FedParent | null {
  const index = getIndex(source)
  const protection = index.parentByChildCircuitId.get(circuitId)
  if (!protection) return null
  const parent = index.circuitsById.get(protection.feedFrom.circuitId)
  const moduleEndpoint = parent?.circuit.endpoints.find((endpoint) => endpoint.id === protection.feedFrom.moduleEndpointId)
  if (!parent || !moduleEndpoint) return null
  return {
    parentCircuit: parent.circuit,
    parentPanel: parent.panel,
    moduleEndpoint,
    outputIndex: protection.feedFrom.outputIndex,
    protection,
  }
}

/**
 * Fed heads and their child circuits that hang under `parent`, optionally narrowed to one module
 * and one of its outputs. Heads keep panel/protection order.
 */
export function fedChildrenOf(
  source: FedPanelSource,
  parent: Circuit | string,
  moduleEndpointId?: string,
  outputIndex?: number
): FedChild[] {
  const parentId = typeof parent === 'string' ? parent : parent.id
  return getIndex(source).heads
    .filter(({ protection }) => {
      const anchor = protection.feedFrom
      return anchor.circuitId === parentId &&
        (moduleEndpointId === undefined || anchor.moduleEndpointId === moduleEndpointId) &&
        (outputIndex === undefined || anchor.outputIndex === outputIndex)
    })
    .map(({ panel, protection }) => ({ panel, protection, circuits: protection.circuits ?? [] }))
}

/** Number of endpoint outputs a module draws (its stored `endpointCount`, at least one). */
function moduleOutputCount(module: Endpoint): number {
  return module.domoticaProps?.endpointCount ?? 1
}

/**
 * Checks that `protection.feedFrom` points at a real output: the circuit and module exist, the module
 * is a drawn horizontal domotica module, the output index is within the module's outputs, and no
 * other fed head claims the same (module, output).
 */
export function validateFedAnchor(source: FedPanelSource, protection: ProtectionDevice): FedAnchorValidation {
  const anchor = protection.feedFrom
  if (!anchor) return { ok: false, problem: 'circuit_missing' }
  const index = getIndex(source)
  const found = index.circuitsById.get(anchor.circuitId) ?? findCircuitDirect(resolvePanels(source), anchor.circuitId)
  if (!found) return { ok: false, problem: 'circuit_missing' }
  const moduleEndpoint = found.circuit.endpoints.find((endpoint) => endpoint.id === anchor.moduleEndpointId)
  if (!moduleEndpoint || moduleEndpoint.symbol !== 'domotica') return { ok: false, problem: 'module_missing' }
  if (!isDrawnHorizontalDomotica(moduleEndpoint, found.circuit.endpoints)) return { ok: false, problem: 'module_not_horizontal' }
  if (!Number.isInteger(anchor.outputIndex) || anchor.outputIndex < 0 || anchor.outputIndex >= moduleOutputCount(moduleEndpoint)) {
    return { ok: false, problem: 'output_out_of_range' }
  }
  const claimants = index.headsByOutput.get(outputKey(anchor)) ?? [protection]
  if (claimants.some((other) => other.id !== protection.id)) return { ok: false, problem: 'duplicate_output_head' }
  return { ok: true, parentCircuit: found.circuit, parentPanel: found.panel, moduleEndpoint }
}

/** Direct lookup for an anchor whose protection is not (yet) in the index, e.g. a candidate before it is added. */
function findCircuitDirect(panels: readonly Panel[], circuitId: string): { circuit: Circuit; panel: Panel } | null {
  for (const panel of panels) {
    const circuit =
      panel.circuits.find((candidate) => candidate.id === circuitId) ??
      panel.protections.flatMap((protection) => protection.circuits ?? []).find((candidate) => candidate.id === circuitId)
    if (circuit) return { circuit, panel }
    const nested = findCircuitDirect(panel.subPanels ?? [], circuitId)
    if (nested) return nested
  }
  return null
}

const EMPTY_IDS: ReadonlySet<string> = new Set()
const subtreeProtectionIdsByPanel = new WeakMap<Panel, ReadonlySet<string>>()
const subtreeCircuitIdsByPanel = new WeakMap<Panel, ReadonlySet<string>>()

interface FedSubtreeIds {
  protectionIds: ReadonlySet<string>
  circuitIds: ReadonlySet<string>
}

function collectFedSubtreeIds(panel: Panel): FedSubtreeIds {
  const heads = (panel.protections ?? []).filter(isFedProtection)
  if (heads.length === 0) return { protectionIds: EMPTY_IDS, circuitIds: EMPTY_IDS }
  const circuitIds = new Set<string>()
  for (const head of heads) for (const id of collectFedHeadCircuitIds(panel, head)) circuitIds.add(id)
  const protectionIds = new Set(heads.map((head) => head.id))
  // A protection behind a fed head (an MCB on a fed RCD, or nested behind a fed circuit) is an ordinary board
  // protection whose circuits all belong to the subtree.
  for (const protection of panel.protections ?? []) {
    if (protectionIds.has(protection.id)) continue
    const own = protection.circuits ?? []
    if (own.length > 0 && own.every((circuit) => circuitIds.has(circuit.id))) protectionIds.add(protection.id)
  }
  return { protectionIds, circuitIds }
}

function getFedSubtreeIds(panel: Panel): FedSubtreeIds {
  const protectionIds = subtreeProtectionIdsByPanel.get(panel)
  const circuitIds = subtreeCircuitIdsByPanel.get(panel)
  if (protectionIds && circuitIds) return { protectionIds, circuitIds }
  const ids = collectFedSubtreeIds(panel)
  // Plain fixtures and Immer drafts can still change in place; cache finalized panels only.
  if (!isDraft(panel) && Object.isFrozen(panel) && Object.isFrozen(panel.protections)) {
    subtreeProtectionIdsByPanel.set(panel, ids.protectionIds)
    subtreeCircuitIdsByPanel.set(panel, ids.circuitIds)
  }
  return ids
}

/**
 * Whether `protection` belongs to a subtree fed from a module output: the fed head itself, or an
 * ordinary protection grouped behind a fed RCD/RCBO. Those are never on the board's main bus.
 */
export function isFedSubtreeProtection(panel: Panel, protection: ProtectionDevice): boolean {
  if (protection.feedFrom) return true
  return getFedSubtreeIds(panel).protectionIds.has(protection.id)
}

/** Whether `circuitId` is reached through a fed head of this panel (so it is not a main-bus circuit). */
export function isFedChildCircuit(panel: Panel, circuitId: string): boolean {
  return getFedSubtreeIds(panel).circuitIds.has(circuitId)
}

/** Whether the panel has any fed head (cheap guard before the main-bus filters run). */
export function panelHasFedProtections(panel: Panel): boolean {
  return (panel.protections ?? []).some(isFedProtection)
}
