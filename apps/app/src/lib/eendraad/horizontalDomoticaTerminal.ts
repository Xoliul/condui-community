import type { Branch, Circuit, Endpoint, Panel, ProtectionDevice } from '@/types/schema'
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import { isChildOfDrawnHorizontalDomotica, isDrawnHorizontalDomotica, isHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'
import { getDomoticaOutputLegs } from '@/lib/eendraad/domoticaForkLegs'
import { initializeBranchesIfNeeded } from '@/lib/layout/endpointChains'
import { getBranchStem } from '@/lib/wires/riserStems'
import { getTrunkDevicePosition, getTrunkDeviceStem } from '@/lib/eendraad/trunkDeviceStems'

/**
 * Terminal rule of the horizontal domotica module (`domoticaProps.oneWireLayout === 'horizontal'`).
 *
 * A horizontal module is the last thing on its circuit: no sibling continues past it on its
 * branch, no further branch or fork leaves the circuit after it and no trunk device sits after
 * it. A domotica module may stand on its outputs (at any depth), but only as the last device of its
 * line (main run or leg): nothing follows it, and it never stores a layout of its own. It also never
 * belongs to the supply side (see "Supply assembly" below). One pure
 * module backs the properties field, the commands, the drop targets and the transaction
 * invariant so they cannot disagree. Existing data that already violates the rule is never
 * changed here; the rule only refuses to offer or add more.
 */

export const HORIZONTAL_DOMOTICA_TERMINAL_MESSAGE =
  'A horizontal domotica module is the last device on its row; nothing can be placed after it in that row.'
export const DOMOTICA_LAYOUT_LOCKED_MESSAGE =
  'A circuit with several domotica modules draws them all vertically or all horizontally; the layout can no longer be changed.'
export const DOMOTICA_LAYOUT_MIXED_MESSAGE =
  'The domotica modules of a circuit are all vertical or all horizontal; add the same kind as the first one.'
export const HORIZONTAL_DOMOTICA_NO_NESTING_MESSAGE =
  'A domotica module on the output of a horizontal module is the last device on its line; nothing can be placed after it.'

export const HORIZONTAL_DOMOTICA_TOP_LEVEL_MESSAGE =
  'A horizontal domotica module cannot be placed on the output of another module.'

export const HORIZONTAL_DOMOTICA_NO_SUPPLY_MESSAGE =
  'A horizontal domotica module cannot be part of a supply assembly.'

type CircuitShape = Pick<Circuit, 'endpoints' | 'branches' | 'trunkDevices'> & Partial<Pick<Circuit, 'subCircuitIds'>>

/** The symbols on the line (main run or leg) of an output that `endpoint` stands on, in chain order. */
export function getDomoticaLineMembers(endpoints: readonly Endpoint[], endpoint: Endpoint): Endpoint[] {
  const ref = endpoint.domoticaChildProps
  if (!ref) return []
  const output = endpoints.filter((candidate) => {
    const other = candidate.domoticaChildProps
    return other?.parentEndpointId === ref.parentEndpointId && other.outputIndex === ref.outputIndex &&
      other.outputGroup === ref.outputGroup
  })
  return getDomoticaOutputLegs(output).find((leg) => leg.members.some((member) => member.id === endpoint.id))?.members ?? []
}

/** Whether another symbol follows `endpoint` on its line. */
export function hasContentAfterOnLine(endpoints: readonly Endpoint[], endpoint: Endpoint): boolean {
  const members = getDomoticaLineMembers(endpoints, endpoint)
  const index = members.findIndex((member) => member.id === endpoint.id)
  return index >= 0 && index < members.length - 1
}

/** Whether `endpoint` stands (at any depth) under the module `moduleId`. */
function isUnderModule(endpoints: readonly Endpoint[], endpoint: Endpoint, moduleId: string): boolean {
  const seen = new Set<string>()
  let parentId = endpoint.domoticaChildProps?.parentEndpointId
  while (parentId && !seen.has(parentId)) {
    if (parentId === moduleId) return true
    seen.add(parentId)
    parentId = endpoints.find((candidate) => candidate.id === parentId)?.domoticaChildProps?.parentEndpointId
  }
  return false
}

/** Modules nested under `moduleId` (any depth) that have something after them on their line. */
export function countNestedModulesWithContentAfter(endpoints: readonly Endpoint[], moduleId: string): number {
  return endpoints.filter((candidate) =>
    candidate.symbol === 'domotica' && isUnderModule(endpoints, candidate, moduleId) &&
    hasContentAfterOnLine(endpoints, candidate)).length
}

/*
 * Supply assembly: a horizontal module is never part of the supply/feed topology. Supply trunk
 * devices, supply-assembly nodes and DC buses are handled by the project-level invariant
 * (commands/project/horizontalDomoticaIntegrity.ts). The circuit-level checks below decide
 * whether a module on a circuit sits on the supply side: on a DC bus rail or converter lane,
 * or on a circuit that hangs on a supply tap, a converter backup port or a DC bus.
 */

/** The records a circuit hangs under; they carry supply markers a bare circuit does not. */
export interface SupplySideOwner {
  protection?: Pick<ProtectionDevice, 'supplyTap' | 'dcBusId' | 'directDcBusFeeder'>
  panel?: Pick<Panel, 'virtual'>
}

type SupplyCircuitShape = Pick<Circuit, 'supplyTap' | 'supplySource' | 'dcBusSource'>

export function isCircuitOnSupplySide(circuit: SupplyCircuitShape, owner?: SupplySideOwner): boolean {
  return !!(
    circuit.supplyTap ||
    circuit.supplySource ||
    circuit.dcBusSource ||
    owner?.protection?.supplyTap ||
    owner?.protection?.dcBusId ||
    owner?.protection?.directDcBusFeeder ||
    owner?.panel?.virtual?.kind === 'supply-taps'
  )
}

/** Whether the endpoint sits on a DC bus rail, a converter lane or a supply-side circuit. */
export function isEndpointInSupplyAssembly(
  circuit: CircuitShape & SupplyCircuitShape,
  endpointId: string,
  owner?: SupplySideOwner
): boolean {
  const endpoint = circuit.endpoints.find((candidate) => candidate.id === endpointId)
  if (!endpoint) return false
  if (endpoint.converterDcConnection) return true
  if (circuit.branches?.some((branch) => branch.dcBusId && branch.endpointIds.includes(endpointId)))
    return true
  return isCircuitOnSupplySide(circuit, owner)
}

/** The drop-target fields that mean "somewhere on the supply side"; `DropTarget` satisfies it. */
export interface SupplyDropTargetFields {
  type?: string | null
  supplyTapAnchor?: unknown
  supplyDeviceInsertIndex?: number
  supplyFeedScope?: string
  supplyPanelInput?: boolean
  supplyConverterDcBranch?: string
  supplyConverterDcConnectionIndex?: number
  supplyDcBusId?: string
  supplyDcBusBranchId?: string
  converterGridPlacement?: string
  changeoverGridPlacement?: string
  supplyConverterChangeoverSlot?: boolean
  dcBusId?: string
  converterDcConnection?: unknown
  branchDeviceInsertIndex?: number
}

/**
 * Whether a drop at `target` lands in the supply assembly: a supply wire, tap, converter or DC
 * bus zone, or a circuit that itself hangs on the supply side (`circuit` and `owner` describe the
 * circuit the target resolves to, when it has one).
 */
export function isDropTargetIntoSupplyAssembly(
  target: SupplyDropTargetFields,
  circuit?: SupplyCircuitShape,
  owner?: SupplySideOwner
): boolean {
  if (typeof target.type === 'string' && target.type.startsWith('supply')) return true
  if (
    target.supplyTapAnchor ||
    target.supplyDeviceInsertIndex !== undefined ||
    target.supplyFeedScope ||
    target.supplyPanelInput ||
    target.supplyConverterDcBranch ||
    target.supplyConverterDcConnectionIndex !== undefined ||
    target.supplyDcBusId ||
    target.supplyDcBusBranchId ||
    target.converterGridPlacement ||
    target.changeoverGridPlacement ||
    target.supplyConverterChangeoverSlot ||
    target.dcBusId ||
    target.converterDcConnection ||
    target.branchDeviceInsertIndex !== undefined
  )
    return true
  return !!circuit && isCircuitOnSupplySide(circuit, owner)
}

export interface ContinuationAfterModule {
  /** Non-output endpoints that follow the module on its own branch. */
  siblingEndpointIds: string[]
  /** Root branches stored after the module's branch. */
  branchIds: string[]
  /** Forks that leave the module or a sibling after it. */
  forkBranchIds: string[]
  /** Trunk devices positioned after the module's branch. */
  trunkDeviceIds: string[]
  /** Circuits nested under this one (a protection with its own circuit further up the trunk). */
  nestedCircuitIds: string[]
}

export function countContinuation(continuation: ContinuationAfterModule): number {
  return (
    continuation.siblingEndpointIds.length +
    continuation.branchIds.length +
    continuation.forkBranchIds.length +
    continuation.trunkDeviceIds.length +
    continuation.nestedCircuitIds.length
  )
}

interface ModuleSite {
  branches: Branch[]
  branch: Branch
  branchIndex: number
  /** Index among the branches that do not fork from another branch (drawing order: trunk first, then risers). */
  rootIndex: number
  /** The trunk (0) or riser the module's row is on. The module is the last thing on that stem. */
  stem: number
  /** Index among the rows of its own stem. */
  stemRootIndex: number
  moduleIndex: number
}

function locateModule(circuit: CircuitShape, moduleId: string): ModuleSite | null {
  const branches = initializeBranchesIfNeeded(circuit) as Branch[]
  const branchIndex = branches.findIndex((branch) => branch.endpointIds.includes(moduleId))
  if (branchIndex < 0) return null
  const branch = branches[branchIndex]!
  // Rows are drawn trunk first, then each riser, each in stored order.
  const roots = branches.filter((candidate) => isOneWireRootRow(candidate))
    .map((candidate, index) => ({ candidate, index, stem: getBranchStem(candidate) }))
    .sort((a, b) => a.stem - b.stem || a.index - b.index)
  const own = roots.findIndex((item) => item.candidate === branch)
  const stem = getBranchStem(branch)
  const rootIndex = !isOneWireRootRow(branch) ? -1 : own
  const stemRootIndex = !isOneWireRootRow(branch) ? -1 : roots.slice(0, own).filter((item) => item.stem === stem).length
  return { branches, branch, branchIndex, rootIndex, stem, stemRootIndex, moduleIndex: branch.endpointIds.indexOf(moduleId) }
}

/** What follows the module on its circuit, or null when the module is not on a branch. */
export function getContinuationAfterDomoticaModule(
  circuit: CircuitShape,
  moduleId: string
): ContinuationAfterModule | null {
  const site = locateModule(circuit, moduleId)
  if (!site) return null
  const byId = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint]))
  const after = site.branch.endpointIds.slice(site.moduleIndex + 1)
  const siblingEndpointIds = after.filter((id) => !byId.get(id)?.domoticaChildProps)
  const anchors = new Set([moduleId, ...siblingEndpointIds])
  const forkBranchIds = site.branches
    .filter((branch) => branch.forkFrom && anchors.has(branch.forkFrom.afterEndpointId))
    .map((branch) => branch.id)
  // Other rows, above or beside, never follow a module: the layout reserves its height. Its own row does, and so
  // does a trunk device after it (the rule that keeps an impossible switch from being offered).
  const branchIds: string[] = []
  const trunkDeviceIds =
    site.rootIndex < 0
      ? []
      : (circuit.trunkDevices ?? [])
          .filter((device) => !device.converterDcConnection && getTrunkDeviceStem(device) === site.stem &&
            getTrunkDevicePosition(device) > site.stemRootIndex)
          .map((device) => device.id)
  // A nested circuit (its protection sits on the trunk after the rows) continues past the module too.
  const nestedCircuitIds = [...(circuit.subCircuitIds ?? [])]
  return { siblingEndpointIds, branchIds, forkBranchIds, trunkDeviceIds, nestedCircuitIds }
}

/** The top-level modules of a circuit, in row order. */
export function getTopLevelDomoticaModules(circuit: Pick<Circuit, 'endpoints' | 'branches'>): Endpoint[] {
  const order = new Map((circuit.branches ?? []).flatMap((branch) => branch.endpointIds).map((id, index) => [id, index] as const))
  return circuit.endpoints
    .filter((endpoint) => endpoint.symbol === 'domotica' && !endpoint.domoticaChildProps)
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0))
}

/**
 * With two or more modules on a circuit they are all vertical or all horizontal, and the first one
 * decided: the layout can no longer be switched. A single module may still be switched. A saved
 * circuit that mixes both can be repaired: with `moduleId`, a module that differs from the first
 * one is not locked.
 */
export function isDomoticaLayoutLocked(circuit: Pick<Circuit, 'endpoints' | 'branches'>, moduleId?: string): boolean {
  const modules = getTopLevelDomoticaModules(circuit)
  if (modules.length < 2) return false
  const module = modules.find((candidate) => candidate.id === moduleId)
  return !module || isHorizontalDomotica(module) === isHorizontalDomotica(modules[0])
}

/** Whether the top-level modules of a circuit use both layouts. */
export function hasMixedDomoticaLayouts(circuit: Pick<Circuit, 'endpoints' | 'branches'>): boolean {
  return new Set(getTopLevelDomoticaModules(circuit).map((module) => isHorizontalDomotica(module))).size > 1
}

/** The layout the first module of the circuit chose, or null without modules. */
export function getCircuitDomoticaLayout(circuit: Pick<Circuit, 'endpoints' | 'branches'>): 'horizontal' | 'vertical' | null {
  const first = getTopLevelDomoticaModules(circuit)[0]
  return first ? (isHorizontalDomotica(first) ? 'horizontal' : 'vertical') : null
}

export type HorizontalDomoticaSwitchBlock =
  | 'layout_locked'
  | 'not_a_module'
  | 'nested'
  | 'dc_bus'
  | 'supply_assembly'
  | 'has_nested_modules'
  | 'continuation'

/**
 * Why `moduleId` cannot be switched to the horizontal layout, or null when it can. The one rule
 * for both the Layout field and `properties.edit`. Switching back to vertical is always allowed.
 */
export function getHorizontalDomoticaSwitchBlock(
  circuit: CircuitShape & Partial<SupplyCircuitShape>,
  moduleId: string,
  owner?: SupplySideOwner
): HorizontalDomoticaSwitchBlock | null {
  const module = circuit.endpoints.find((endpoint) => endpoint.id === moduleId)
  if (!module || module.symbol !== 'domotica') return 'not_a_module'
  if (module.domoticaChildProps) return 'nested'
  if (isDomoticaLayoutLocked(circuit, moduleId)) return 'layout_locked'
  return getHorizontalDomoticaDrawBlock(circuit, moduleId, owner)
}

/** Why the module cannot be drawn horizontal where it stands, whatever the other modules of its circuit use. */
export function getHorizontalDomoticaDrawBlock(
  circuit: CircuitShape & Partial<SupplyCircuitShape>,
  moduleId: string,
  owner?: SupplySideOwner
): Exclude<HorizontalDomoticaSwitchBlock, 'layout_locked' | 'nested'> | null {
  const site = locateModule(circuit, moduleId)
  if (!site) return 'not_a_module'
  if (site.branch.dcBusId) return 'dc_bus'
  if (isEndpointInSupplyAssembly(circuit, moduleId, owner)) return 'supply_assembly'
  // Nested modules may stay, as long as each is the last device on its line.
  if (countNestedModulesWithContentAfter(circuit.endpoints, moduleId) > 0) return 'has_nested_modules'
  const continuation = getContinuationAfterDomoticaModule(circuit, moduleId)
  return continuation && countContinuation(continuation) > 0 ? 'continuation' : null
}

export interface HorizontalDomoticaViolation {
  /** Items that continue past the module. */
  after: number
  /** Domotica modules nested on its outputs (any depth) that have something after them on their line. */
  nested: number
}

/** Per horizontal module in `circuit` that breaks the rule, what breaks it. */
export function getHorizontalDomoticaViolations(
  circuit: CircuitShape
): Map<string, HorizontalDomoticaViolation> {
  const violations = new Map<string, HorizontalDomoticaViolation>()
  for (const endpoint of circuit.endpoints) {
    if (!isHorizontalDomotica(endpoint)) continue
    const continuation = getContinuationAfterDomoticaModule(circuit, endpoint.id)
    const nested = countNestedModulesWithContentAfter(circuit.endpoints, endpoint.id)
    const after = continuation ? countContinuation(continuation) : 0
    if (after > 0 || nested > 0) violations.set(endpoint.id, { after, nested })
  }
  return violations
}

export function circuitHasHorizontalDomotica(circuit: Pick<Circuit, 'endpoints'>): boolean {
  return circuit.endpoints.some(isHorizontalDomotica)
}

/** The drop-target fields the terminal rule reads; `DropTarget` satisfies it. */
export interface TerminalDropTargetFields {
  type?: string | null
  endpointId?: string
  insertAfterEndpointId?: string | null
  branchEndpoints?: string[]
  branchInsertIndex?: number
  circuitTrunkBranchSlot?: number
  /** Riser fields of the drop: the stem the row lands on, or a brand-new riser. */
  branchStem?: number
  newRiser?: boolean
  forkAfterEndpointId?: string
  domoticaOutput?: { group: string; index: number; expands?: boolean }
  domoticaChildDropIntent?: 'replace' | 'insertBefore' | 'insertAfter'
  dcBusId?: string
  converterDcConnection?: unknown
}

/**
 * Whether a drop at `target` on `circuit` would put something after one of its horizontal
 * modules: an insert/append on the module's branch past it, a new branch or fork after it, or
 * a trunk slot after it. Drops on an output of the module (including its expand zone) and
 * replacing or inserting within an output chain are not "after".
 */
export function isDropTargetAfterHorizontalDomotica(
  circuit: CircuitShape,
  target: TerminalDropTargetFields
): boolean {
  if (target.dcBusId || target.converterDcConnection) return false
  // Placing within a module's own output chains (or its expand zone) is never "after".
  if (target.domoticaOutput || target.domoticaChildDropIntent) return false
  const modules = circuit.endpoints.filter(isHorizontalDomotica)
  if (!modules.length) return false
  const childOf = new Map(circuit.endpoints.map((endpoint) => [endpoint.id, endpoint.domoticaChildProps]))
  const isOutputContent = (id: string | null | undefined) => !!id && !!childOf.get(id)
  for (const module of modules) {
    const site = locateModule(circuit, module.id)
    if (!site) continue
    const siblingsAfter = new Set(
      site.branch.endpointIds
        .slice(site.moduleIndex + 1)
        .filter((id) => !isOutputContent(id))
    )
    const anchors = new Set([module.id, ...siblingsAfter])
    const inModuleBranch = !!target.branchEndpoints?.includes(module.id)
    if (typeof target.insertAfterEndpointId === 'string') {
      if (anchors.has(target.insertAfterEndpointId)) return true
    } else if (inModuleBranch && target.insertAfterEndpointId === undefined) {
      // An append on the module's branch lands after the module (and after any chain).
      return true
    }
    if (target.forkAfterEndpointId && anchors.has(target.forkAfterEndpointId)) return true
  }
  return false
}

/** Whether `endpoint` is an output child of a horizontal module in `circuit` (directly or by chain). */
export function getHorizontalDomoticaParent(
  circuit: Pick<Circuit, 'endpoints'>,
  endpointId: string | undefined
): Endpoint | undefined {
  if (!endpointId) return undefined
  const endpoint = circuit.endpoints.find((candidate) => candidate.id === endpointId)
  const parentId = endpoint?.domoticaChildProps?.parentEndpointId
  if (!parentId) return isHorizontalDomotica(endpoint) ? endpoint : undefined
  const parent = circuit.endpoints.find((candidate) => candidate.id === parentId)
  return isHorizontalDomotica(parent) ? parent : undefined
}

/**
 * Whether placing `symbolId` at `target` would break the nesting rule of a module drawn horizontal
 * (a top-level horizontal module or one nested under it): a module is the last device on its line.
 * Refused: a module that would not be last (inserted before a device, replacing a device that has
 * others after it, or inserted after one that has others after it), and any symbol placed behind a
 * nested module on its line. A module dropped on an output, or at the end of a line, is fine.
 */
export function isDomoticaNestingUnderHorizontalModule(
  circuit: Pick<Circuit, 'endpoints'>,
  target: TerminalDropTargetFields,
  symbolId: string
): boolean {
  const endpoints = circuit.endpoints
  const anchor = target.endpointId ? endpoints.find((endpoint) => endpoint.id === target.endpointId) : undefined
  if (!anchor) return false
  const intent = target.domoticaChildDropIntent
  if (target.domoticaOutput) {
    // On an output of a module drawn horizontal: nothing may land behind a module that ends the output.
    if (anchor.symbol !== 'domotica' || !isDrawnHorizontalDomotica(anchor, endpoints)) return false
    const output = endpoints.filter((candidate) => {
      const ref = candidate.domoticaChildProps
      return ref?.parentEndpointId === anchor.id && ref.outputIndex === target.domoticaOutput!.index
    })
    return getDomoticaOutputLegs(output)[0]?.members.at(-1)?.symbol === 'domotica'
  }
  if (!intent || !anchor.domoticaChildProps || !isChildOfDrawnHorizontalDomotica(anchor, endpoints)) return false
  const isModuleAnchor = anchor.symbol === 'domotica'
  // Anything inserted after a nested module would stand behind it.
  if (intent === 'insertAfter' && isModuleAnchor) return true
  if (symbolId !== 'domotica') return false
  if (intent === 'insertBefore') return true
  return hasContentAfterOnLine(endpoints, anchor)
}
