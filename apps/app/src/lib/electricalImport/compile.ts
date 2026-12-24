import { buildElectricalStructureSnapshot } from '@/lib/electricalStructure'
import { createDefaultSupplyCable } from '@/lib/electrical/supplyCable'
import {
  applyElectricalImportInstallation,
  applyElectricalImportBoardFeed,
  getElectricalImportInstallation,
  moveElectricalImportSupplyToBoard,
} from '@/lib/import/electricalImportTarget'
import { addPanelInProject } from '@/lib/projectMutations/storeActions'
import { buildAutoSitplanPlacement } from '@/lib/plan/autoSitplanPlacement'
import { ensureAllPanelPlacementsInProject } from '@/lib/plan/ensurePanelPlacements'
import { addBuildingFloorView, mutateBuildingFloorView } from '@/lib/projectV2/buildingFloors'
import { endpointSupportsMultiplier } from '@/utils/endpointMultipliers'
import {
  getProjectElectricalInstallation,
  getProjectElectricalPanels,
} from '@/lib/projectV2/electrical'
import type {
  CableSpec,
  Circuit,
  CircuitKind,
  Endpoint,
  Panel,
  PolesConfig,
  ProtectionDevice,
  SymbolKey,
  TrunkDevice,
} from '@/types/schema'
import type { ProjectV2 } from '@/types/projectV2'
import { createEmptyProjectV2, generateId, validateProjectStructure } from '@/utils/project'
import { getElectricalImportPlans } from './types'
import { splitImportPanelByBoard, type ElectricalImportBoard } from './boards'
import { resolveImportEndpointSymbols, type ElectricalImportEndpointSymbol } from './endpointSymbols'
import { getDerivedCircuitKind } from '@/lib/circuitKind'
import { hideInlineConverterMetadataByDefault } from '@/lib/conversionLabels'
import { syncDerivedEndpointFlags } from '@/lib/eendraad/endpointInsertAfter'
import { getSymbolById } from '@/lib/symbols'
import {
  applyEnergyEndpointDefaults,
  getEndpointTypeFromSymbol,
  getSymbolKeyFromSymbol,
} from '@/utils/symbolMapping'
import { isVirtualOneWireOnlySymbol } from '@/lib/plan/situationPlanSymbolEligibility'
import { compileElectricalImportSupply } from './compileSupply'
import { addMissingDcConverters, expandImportBranches } from './dcConverters'
import { validateElectricalImport } from './validate'
import type {
  ElectricalImportCircuit,
  ElectricalImportDocument,
  ElectricalImportEndpoint,
  ElectricalImportPlan,
  ElectricalImportProtection,
} from './types'

export const DEFAULT_CABLE: CableSpec = { kind: 'XVB', conductors: 3, sectionMm2: 2.5, hasPE: true }

/** Group refs the Vision Service generates (`p1-group-bus`, `group-d2`, `group-d2~2`). They are
 * bookkeeping, never a code the user should see; other group refs (such as "D1") are.
 */
const GENERATED_GROUP_REF = /^(?:p\d+-group-.+|group-[a-z]{1,2}\d{1,2}(?:[-~]\d+)*)$/

/** Compile only NEW semantic branches through the same native compiler used by scans.
 * Existing circuit data is deliberately never serialized into an import document.
 */
export function compileElectricalImportBranches(
  branches: ElectricalImportCircuit['branches'],
  circuitCode: string
): Pick<Circuit, 'branches' | 'endpoints'> {
  const source: ElectricalImportCircuit = {
    ref: 'new-circuit',
    code: circuitCode,
    branches,
    endpoints: [],
  }
  const validated = validateElectricalImport({
    format: 'condui-electrical-import',
    version: 1,
    project: { name: 'New branches' },
    installation: { voltageSystem: null },
    panel: { ref: 'new-panel', name: 'New branches', groups: [], circuits: [source] },
  })
  if (!validated.success)
    throw new Error(validated.diagnostics.map(({ message }) => message).join('\n'))
  if (branches.some((branch) => branch.endpoints.some((endpoint) => endpoint.quantity != null)))
    throw new Error('Endpoint quantity is unsupported for branch additions; use repeated branches.')
  const circuit = compileCircuit(validated.document.panel.circuits[0]!, circuitCode, new Map())
  return { branches: circuit.branches, endpoints: circuit.endpoints }
}

function poleCount(config: PolesConfig | null | undefined): number | undefined {
  return config ? Number.parseInt(config, 10) : undefined
}

function compileProtection(
  source: ElectricalImportProtection,
  fallbackLabel: string
): ProtectionDevice {
  return {
    id: generateId(),
    type: source.type,
    label: source.label ?? fallbackLabel,
    ratingA: source.ratingA ?? undefined,
    curve: source.curve ?? undefined,
    sensitivityMa: source.sensitivityMa ?? undefined,
    residualCurrentType: source.residualCurrentType ?? undefined,
    polesConfig: source.poles ?? undefined,
    poles: poleCount(source.poles),
    breakingCapacityKa: source.breakingCapacityKa ?? undefined,
    circuits: [],
  }
}

function defaultSymbol(type: ElectricalImportEndpoint['type']): SymbolKey {
  if (type === 'socket') return 'socket'
  if (type === 'switch') return 'switch'
  if (type === 'light_point') return 'light_point'
  if (type === 'domotica') return 'domotica'
  return 'fixed_appliance_generic'
}

type EndpointSymbolOverrides = ReturnType<typeof resolveImportEndpointSymbols>

/** The endpoint as Condui creates it when the user places this symbol on a circuit. */
function compileExactEndpoint(
  source: ElectricalImportEndpoint,
  circuitCode: string,
  symbolId: ElectricalImportEndpointSymbol['symbol']
): Endpoint {
  const symbol = getSymbolById(symbolId)!
  const endpoint: Endpoint = {
    id: generateId(),
    type: getEndpointTypeFromSymbol(symbol)!,
    symbol: getSymbolKeyFromSymbol(symbol),
    label: circuitCode,
    notes: source.notes ?? undefined,
    placements: [],
  }
  applyEnergyEndpointDefaults(endpoint)
  return endpoint
}

function compileEndpoint(source: ElectricalImportEndpoint, circuitCode: string): Endpoint {
  return {
    id: generateId(),
    type: source.type,
    symbol: source.symbol ?? defaultSymbol(source.type),
    label: circuitCode,
    notes: source.notes ?? undefined,
    placements: [],
    ...(source.type === 'socket' && source.socketCount != null
      ? { socketProps: { socketCount: source.socketCount } }
      : {}),
    ...(source.type === 'socket' && source.waterproof === true
      ? { socketProps: { socketCount: source.socketCount ?? undefined, waterproof: true } }
      : {}),
    ...(source.type === 'light_point' && source.waterproof === true
      ? { lightPointProps: { waterproof: true } }
      : {}),
  }
}

function inferCircuitKind(source: ElectricalImportCircuit): CircuitKind {
  if (source.kind) return source.kind
  const endpointTypes = new Set(
    [...source.branches.flatMap(({ endpoints }) => endpoints), ...source.endpoints].map(
      ({ type }) => type
    )
  )
  if (endpointTypes.size === 1 && endpointTypes.has('socket')) return 'sockets'
  if (endpointTypes.size === 1 && endpointTypes.has('light_point')) return 'lighting'
  if (endpointTypes.size === 1 && endpointTypes.has('fixed_appliance')) return 'fixed_appliance'
  if (endpointTypes.size > 1) return 'mixed'
  return 'other'
}

function compileCircuit(
  source: ElectricalImportCircuit,
  fallbackCode: string,
  quantityByEndpointId: Map<string, number>,
  endpointSymbols?: EndpointSymbolOverrides
): Circuit {
  const code = source.code ?? fallbackCode
  const endpoints: Endpoint[] = []
  const endpointIdByRef = new Map<string, string>()
  const compiledBySource: Array<{ source: ElectricalImportEndpoint; endpoint: Endpoint }> = []
  const branches: NonNullable<Circuit['branches']> = expandImportBranches(source).map((sourceBranch) => {
    const endpointIds = sourceBranch.endpoints.map((sourceEndpoint) => {
      const symbol = endpointSymbols?.get(sourceEndpoint)
      const endpoint = symbol
        ? compileExactEndpoint(sourceEndpoint, code, symbol)
        : compileEndpoint(sourceEndpoint, code)
      if (sourceEndpoint.quantity != null && endpointSupportsMultiplier(endpoint)) {
        quantityByEndpointId.set(endpoint.id, sourceEndpoint.quantity)
      }
      endpoints.push(endpoint)
      compiledBySource.push({ source: sourceEndpoint, endpoint })
      if (sourceEndpoint.ref) endpointIdByRef.set(sourceEndpoint.ref, endpoint.id)
      return endpoint.id
    })
    return { id: generateId(), label: '', endpointIds }
  })
  for (const item of compiledBySource) {
    const controlledEndpointIds = item.source.controls
      ?.map((ref) => endpointIdByRef.get(ref))
      .filter((id): id is string => id != null)
    if (controlledEndpointIds?.length) {
      item.endpoint.controlledEndpointIds = controlledEndpointIds
    }
  }
  branches.forEach((branch, index) => {
    branch.label = `${code}${index + 1}`
    const branchEndpointIds = new Set(branch.endpointIds)
    endpoints.forEach((endpoint) => {
      if (branchEndpointIds.has(endpoint.id)) endpoint.label = branch.label
    })
  })
  const cable: CableSpec = source.cable
    ? {
        kind: source.cable.kind ?? DEFAULT_CABLE.kind,
        conductors: source.cable.conductors ?? DEFAULT_CABLE.conductors,
        sectionMm2: source.cable.sectionMm2 ?? DEFAULT_CABLE.sectionMm2,
        hasPE: source.cable.hasPE ?? DEFAULT_CABLE.hasPE,
        fireClass: source.cable.fireClass ?? undefined,
        customKind: source.cable.customKind ?? undefined,
      }
    : { ...DEFAULT_CABLE }
  const circuit: Circuit = {
    id: generateId(),
    code,
    kind: inferCircuitKind(source),
    cable,
    inTube: source.cable?.inTube ?? undefined,
    wireRoute: source.cable?.route ?? undefined,
    notes: source.notes ?? source.label ?? undefined,
    endpoints,
    branches: branches.length ? branches : undefined,
  }
  if (compiledBySource.some((item) => endpointSymbols?.has(item.source))) {
    syncDerivedEndpointFlags(circuit)
    // A converter with something behind it hides its listing text, as after a drop.
    const lastIds = new Set(branches.map((branch) => branch.endpointIds.at(-1)))
    for (const endpoint of endpoints) {
      if (!lastIds.has(endpoint.id)) hideInlineConverterMetadataByDefault(endpoint)
    }
    // Circuits made in the editor store 'other' where nothing gives them a kind.
    if (!source.kind) {
      const derived = getDerivedCircuitKind(circuit)
      circuit.kind = derived === 'empty' ? 'other' : derived
    }
  }
  return circuit
}

const circuitCodeCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

export function compareImportCircuits(a: ElectricalImportCircuit, b: ElectricalImportCircuit): number {
  if (a.order != null || b.order != null) {
    if (a.order == null) return 1
    if (b.order == null) return -1
    if (a.order !== b.order) return a.order - b.order
  }
  return circuitCodeCollator.compare(a.code ?? a.ref, b.code ?? b.ref)
}

function compileSupplyDevice(
  source: NonNullable<ElectricalImportDocument['installation']['supply']>['devices'][number],
  index: number
): TrunkDevice {
  if (source.type === 'energy_meter') {
    return {
      id: generateId(),
      type: 'energy_meter',
      symbol: 'energy_meter',
      label: source.label ?? 'kWh',
      energyMeterProps: {
        polesConfig: source.poles ?? undefined,
        poles: poleCount(source.poles),
      },
      trunkPosition: index,
    }
  }
  const protection = source.protection
  return {
    id: generateId(),
    type: 'protection',
    symbol: protection.type.toLowerCase() as Extract<
      SymbolKey,
      'mcb' | 'rcd' | 'rcbo' | 'fuse' | 'main_switch'
    >,
    label: protection.label ?? protection.type,
    protectionType: protection.type,
    ratingA: protection.ratingA ?? undefined,
    curve: protection.curve ?? undefined,
    sensitivityMa: protection.sensitivityMa ?? undefined,
    residualCurrentType: protection.residualCurrentType ?? undefined,
    polesConfig: protection.poles ?? undefined,
    poles: poleCount(protection.poles),
    breakingCapacityKa: protection.breakingCapacityKa ?? undefined,
    trunkPosition: index,
  }
}

function compileRecognizedPlan(
  project: ProjectV2,
  plan: ElectricalImportPlan,
  floorId: string,
  circuits: Circuit[],
  warnings: string[]
): void {
  const floor = project.building.floors.find(({ id }) => id === floorId)
  if (!floor) throw new Error('The project scaffold has no floor for the recognized plan.')

  const background = plan.source.background
  const backgroundScale = background ? 1200 / Math.max(background.width, background.height) : null
  const displayWidth = background
    ? background.width * backgroundScale!
    : plan.source.width * (1200 / Math.max(plan.source.width, plan.source.height))
  const displayHeight = background
    ? background.height * backgroundScale!
    : plan.source.height * (1200 / Math.max(plan.source.width, plan.source.height))
  const scaleX = displayWidth / plan.source.width
  const scaleY = displayHeight / plan.source.height
  const scalarScale = Math.sqrt(scaleX * scaleY)
  const point = ({ x, y }: { x: number; y: number }) => ({ x: x * scaleX, y: y * scaleY })
  const wallIdByRef = new Map<string, string>()
  const walls = plan.floor.walls.map((source) => {
    const id = generateId()
    wallIdByRef.set(source.ref, id)
    if (source.confidence < 0.5) warnings.push(`Low-confidence wall: ${source.ref}.`)
    return {
      id,
      floorId: floor.id,
      points: source.points.map(point),
      thickness: source.thickness == null ? undefined : source.thickness * scalarScale,
    }
  })
  const wallLengthById = new Map(
    walls.map((wall) => {
      const [a, b] = wall.points
      return [wall.id, a && b ? Math.hypot(b.x - a.x, b.y - a.y) : 0]
    })
  )
  const compileOpening = <T extends ElectricalImportPlan['floor']['doors'][number]>(
    source: T,
    kind: 'door' | 'window'
  ) => {
    const wallId = wallIdByRef.get(source.wallRef)
    if (!wallId) {
      warnings.push(`${kind} references unknown wall ${source.wallRef}; skipped.`)
      return null
    }
    if (source.confidence < 0.5) warnings.push(`Low-confidence ${kind} on ${source.wallRef}.`)
    return {
      id: generateId(),
      floorId: floor.id,
      wallId,
      position: source.position,
      segmentIndex: 0,
      centerAlongSegment: (wallLengthById.get(wallId) ?? 0) * source.position,
      width: source.width * scalarScale,
    }
  }
  const doors = plan.floor.doors.flatMap((source) => {
    const opening = compileOpening(source, 'door')
    return opening ? [{ ...opening, swing: source.swing, direction: source.direction }] : []
  })
  const windows = plan.floor.windows.flatMap((source) => {
    const opening = compileOpening(source, 'window')
    return opening ? [opening] : []
  })
  const stairs = plan.floor.stairs.map((source) => {
    if (source.confidence < 0.5) warnings.push('Low-confidence stair.')
    return {
      id: generateId(),
      floorId: floor.id,
      points: source.points.map(point),
      width: source.width * scalarScale,
      stepDepth: (source.stepDepth ?? 25) * scalarScale,
      ...(source.kind === 'spiral'
        ? { spiralPoleDiameter: Math.max(10, source.width * scalarScale * 0.15) }
        : {}),
      cornerStyle: 'sharp' as const,
      cornerMode: 'turn' as const,
      showUpArrow: source.direction !== 'unknown',
      invertUpArrow: source.direction === 'down',
    }
  })
  const committedFloor = mutateBuildingFloorView(project, floor.id, (floorView) => {
    if (plan.floor.name) floorView.name = plan.floor.name
    if (background) {
      const assetId = generateId()
      floorView.planAsset = background.dataUrl
      floorView.planImageOffset = { x: 0, y: 0 }
      floorView.planImageOpacity = background.opacity
      floorView.planImportAsset = {
        id: assetId,
        kind: 'raster',
        sourceName: background.sourceName,
        width: displayWidth,
        height: displayHeight,
        dataUrl: background.dataUrl,
        hasWhiteBackground: true,
        darkModeAware: true,
      }
    }
    floorView.floorPlan = {
      walls,
      doors,
      windows,
      stairs,
      masterWallThickness: (plan.floor.wallThickness ?? 20) * scalarScale,
    }
  })
  if (!committedFloor) throw new Error('Could not commit recognized plan geometry.')

  const circuitsByCode = new Map<string, Circuit[]>()
  circuits.forEach((circuit) => {
    const entries = circuitsByCode.get(circuit.code) ?? []
    entries.push(circuit)
    circuitsByCode.set(circuit.code, entries)
  })
  for (const source of plan.floor.placements) {
    const matches = circuitsByCode.get(source.target.circuitCode) ?? []
    if (matches.length !== 1) {
      warnings.push(
        `Plan placement target circuit ${source.target.circuitCode} is not unique; skipped.`
      )
      continue
    }
    const circuit = matches[0]!
    const branch = circuit.branches?.[source.target.branch - 1]
    const endpointId = branch?.endpointIds[source.target.endpoint - 1]
    const endpoint = endpointId ? circuit.endpoints.find(({ id }) => id === endpointId) : undefined
    if (!endpoint) {
      warnings.push(
        `Unknown plan target ${source.target.circuitCode}/${source.target.branch}/${source.target.endpoint}; skipped.`
      )
      continue
    }
    const instanceIndex = (source.target.instance ?? 1) - 1
    while (endpoint.placements.length <= instanceIndex && endpointSupportsMultiplier(endpoint)) {
      endpoint.placements.push({
        ...endpoint.placements[0]!,
        id: generateId(),
        pos: { ...endpoint.placements[0]!.pos },
      })
    }
    const placement = endpoint.placements[instanceIndex]
    if (!placement) {
      warnings.push(`Plan target instance ${source.target.instance ?? 1} is unsupported; skipped.`)
      continue
    }
    placement.floorId = floor.id
    placement.pos = point(source.position)
    placement.rotationDeg = source.rotationDeg ?? 0
    if (source.rotationDeg != null) placement.rotationMode = 'explicit'
    if (source.confidence < 0.5) {
      warnings.push(
        `Low-confidence placement ${source.target.circuitCode}/${source.target.branch}/${source.target.endpoint}.`
      )
    }
  }
}

type CompiledImportRefs = {
  circuits: Circuit[]
  protectionIdByRef: Map<string, string>
  quantityByEndpointId: Map<string, number>
  endpointSymbols: EndpointSymbolOverrides
}

/** Fills one board with its groups and direct circuits. */
function compileImportPanel(
  panel: Panel,
  groups: ElectricalImportDocument['panel']['groups'],
  circuits: ElectricalImportCircuit[],
  {
    circuits: compiledCircuits,
    protectionIdByRef,
    quantityByEndpointId,
    endpointSymbols,
  }: CompiledImportRefs
): void {
  let circuitNumber = 0
  const orderedUnits: Array<
    | { kind: 'group'; group: ElectricalImportDocument['panel']['groups'][number] }
    | { kind: 'circuit'; circuit: ElectricalImportCircuit }
  > = [
    ...groups.map((group) => ({ kind: 'group' as const, group })),
    ...circuits.map((circuit) => ({ kind: 'circuit' as const, circuit })),
  ].sort((a, b) => {
    const aCircuit =
      a.kind === 'group' ? [...a.group.circuits].sort(compareImportCircuits)[0] : a.circuit
    const bCircuit =
      b.kind === 'group' ? [...b.group.circuits].sort(compareImportCircuits)[0] : b.circuit
    if (!aCircuit) return 1
    if (!bCircuit) return -1
    return compareImportCircuits(aCircuit, bCircuit)
  })

  const compileStandaloneCircuit = (sourceCircuit: ElectricalImportCircuit) => {
    circuitNumber += 1
    const circuit = compileCircuit(
      sourceCircuit,
      String.fromCharCode(64 + circuitNumber),
      quantityByEndpointId,
      endpointSymbols
    )
    compiledCircuits.push(circuit)
    if (sourceCircuit.protection) {
      const protection = compileProtection(sourceCircuit.protection, circuit.code)
      protection.circuits = [circuit]
      panel.protections.push(protection)
      protectionIdByRef.set(sourceCircuit.ref, protection.id)
    } else {
      panel.circuits.push(circuit)
    }
  }

  for (const unit of orderedUnits) {
    if (unit.kind === 'circuit') {
      compileStandaloneCircuit(unit.circuit)
      continue
    }
    const group = unit.group
    // Series devices above the group protection form a chain of single-child feeders:
    // bus -> upstream[0] -> ... -> upstream[n-1] -> group protection -> circuits.
    // A generated ref leaves label and code empty, like a feeder protection added by hand.
    const generated = GENERATED_GROUP_REF.test(group.ref)
    const feeders = [
      ...(group.upstreamProtections ?? []).map((source, index) => ({
        source,
        ref: `${group.ref}-up${index + 1}`,
      })),
      { source: group.protection, ref: group.ref },
    ]
    let previousCarrier: Circuit | undefined
    let groupCircuit!: Circuit
    for (const feeder of feeders) {
      const code = generated ? '' : feeder.ref
      const feederProtection = compileProtection(feeder.source, code)
      const carrier = compileCircuit(
        {
          ref: `${feeder.ref}-carrier`,
          code,
          kind: 'other',
          branches: [],
          endpoints: [],
        },
        code,
        quantityByEndpointId
      )
      feederProtection.circuits = [carrier]
      panel.protections.push(feederProtection)
      protectionIdByRef.set(feeder.ref, feederProtection.id)
      if (previousCarrier) previousCarrier.subCircuitIds = [carrier.id]
      previousCarrier = carrier
      groupCircuit = carrier
    }

    const childCircuitIds: string[] = []
    for (const sourceCircuit of [...group.circuits].sort(compareImportCircuits)) {
      circuitNumber += 1
      const circuit = compileCircuit(
        sourceCircuit,
        String.fromCharCode(64 + circuitNumber),
        quantityByEndpointId,
        endpointSymbols
      )
      compiledCircuits.push(circuit)
      childCircuitIds.push(circuit.id)
      if (sourceCircuit.protection) {
        const protection = compileProtection(sourceCircuit.protection, circuit.code)
        protection.circuits = [circuit]
        panel.protections.push(protection)
        protectionIdByRef.set(sourceCircuit.ref, protection.id)
      } else {
        panel.circuits.push(circuit)
      }
    }
    groupCircuit.subCircuitIds = childCircuitIds
  }
}

function compileSupplyCable(
  source: NonNullable<ElectricalImportDocument['installation']['supply']>['cable'],
  defaultCable: CableSpec
): CableSpec | undefined {
  if (!source) return undefined
  return {
    kind: source.kind ?? defaultCable.kind,
    conductors: source.conductors ?? defaultCable.conductors + (source.hasPE === true ? 1 : 0),
    sectionMm2: source.sectionMm2 ?? defaultCable.sectionMm2,
    hasPE: source.hasPE ?? defaultCable.hasPE,
    fireClass: source.fireClass ?? undefined,
    customKind: source.customKind ?? undefined,
  }
}

export type ElectricalImportCompilation = {
  project: ProjectV2
  warnings: string[]
  /** Protection ids by the `ref` of the circuit or group they protect. */
  protectionIdByRef: ReadonlyMap<string, string>
}

export function compileElectricalImport(
  document: ElectricalImportDocument,
  options?: {
    boards?: readonly ElectricalImportBoard[]
    endpointSymbols?: readonly ElectricalImportEndpointSymbol[]
  }
): ElectricalImportCompilation {
  // Supply is an observed/requested topology, never a best-effort reconstruction.
  // Enforce cross-field constraints even for typed callers bypassing the import UI.
  if (getElectricalImportInstallation(document).supply?.system) {
    const validated = validateElectricalImport(document)
    if (!validated.success)
      throw new Error(
        validated.diagnostics.map(({ path, message }) => `${path}: ${message}`).join('\n')
      )
    document = validated.document
  }
  const project = createEmptyProjectV2(document.project.name)
  project.project.locale = document.project.locale ?? 'nl-BE'
  if (document.project.installer) {
    project.project.installerOverride = {
      name: document.project.installer.name,
      address: document.project.installer.address ?? {
        street: '',
        postalCode: '',
        city: '',
        country: 'BE',
      },
      companyNumber: document.project.installer.companyNumber ?? undefined,
      signatureDataUrl: null,
      logoDataUrl: null,
    }
  }
  const installation = getProjectElectricalInstallation(project)
  const panel = getProjectElectricalPanels(project)[0]
  if (!installation || !panel)
    throw new Error('The project scaffold has no electrical installation.')

  installation.eendraadAutomaticNaming = false
  panel.name = document.panel.name
  panel.protections = []
  panel.circuits = panel.circuits.filter(({ code }) => code === 'PANEL')
  const importWarnings: string[] = []

  const importedInstallation = getElectricalImportInstallation(document)
  if (importedInstallation.address) {
    installation.address = { ...importedInstallation.address }
  }
  const importedSupply = importedInstallation.supply
  const defaultSupplyCable = createDefaultSupplyCable(importedInstallation.voltageSystem ?? installation.nominalVoltage.system)
  const importedSupplyCable = compileSupplyCable(importedSupply?.cable, defaultSupplyCable)
  applyElectricalImportInstallation({
    installation,
    panel,
    voltageSystem: importedInstallation.voltageSystem,
    origin: importedInstallation.origin ?? 'grid',
    supplyCable: importedSupplyCable,
    supplyDevices: (importedSupply?.devices ?? []).map(compileSupplyDevice),
  })

  const boardPanels = splitImportPanelByBoard(document, options?.boards)
  const split = boardPanels.length > 1
  if (split) panel.name = boardPanels[0]!.board!.name
  const refs: CompiledImportRefs = {
    circuits: [],
    protectionIdByRef: new Map(),
    quantityByEndpointId: new Map(),
    // Resolved on the document that is compiled: validation above may have replaced it.
    endpointSymbols: resolveImportEndpointSymbols(document, options?.endpointSymbols),
  }
  const { circuits: compiledCircuits, protectionIdByRef, quantityByEndpointId } = refs
  compileImportPanel(panel, boardPanels[0]!.groups, boardPanels[0]!.circuits, refs)

  const compileSupplySystem = () => {
    if (!importedSupply?.system) return
    const supply = compileElectricalImportSupply(project, panel.id, importedSupply.system)
    importWarnings.push(...supply.warnings)
  }
  if (split) {
    moveElectricalImportSupplyToBoard(installation, panel)
    // The supply builders require a single main panel; further boards attach to the result.
    compileSupplySystem()
    for (const { board, groups, circuits } of boardPanels.slice(1)) {
      const boardPanel: Panel = {
        id: generateId(),
        name: board!.name,
        symbol: 'panel_distribution',
        isMain: true,
        protections: [],
        circuits: [],
        subPanels: [],
      }
      // A board the scan gives its own feed must not end up behind the first board's backup.
      const owner = board!.supply ? null : undefined
      addPanelInProject(project, boardPanel, undefined, undefined, undefined, owner)
      applyElectricalImportBoardFeed({
        installation,
        panels: getProjectElectricalPanels(project),
        panelId: boardPanel.id,
        cable:
          compileSupplyCable(board!.supply?.cable, defaultSupplyCable) ??
          createDefaultSupplyCable(installation.nominalVoltage.system),
        devices: (board!.supply?.devices ?? []).map(compileSupplyDevice),
      })
      compileImportPanel(boardPanel, groups, circuits, refs)
    }
    // The scaffold panel has no plan symbol yet; give every board one, not only the added ones.
    ensureAllPanelPlacementsInProject(project, generateId)
  }

  const defaultFloorId = project.building.floors[0]?.id
  if (!defaultFloorId) throw new Error('The project scaffold has no floor for imported endpoints.')
  for (const circuit of compiledCircuits) {
    for (const endpoint of circuit.endpoints) {
      if (isVirtualOneWireOnlySymbol(endpoint.symbol)) continue
      const placementCount = quantityByEndpointId.get(endpoint.id) ?? 1
      for (let placementIndex = 0; placementIndex < placementCount; placementIndex += 1) {
        const placement = buildAutoSitplanPlacement(project, {
          circuitId: circuit.id,
          floorId: defaultFloorId,
          placementId: generateId(),
        })
        if (!placement) throw new Error(`Could not place imported endpoint ${endpoint.id}.`)
        endpoint.placements.push(placement)
      }
    }
  }

  const plans = getElectricalImportPlans(document)
  for (const [planIndex, plan] of plans.entries()) {
    let floorId = project.building.floors[planIndex]?.id
    if (!floorId) {
      floorId = generateId()
      addBuildingFloorView(project, {
        id: floorId,
        name: plan.floor.name ?? `Floor ${planIndex + 1}`,
        layers: [],
        floorPlan: { walls: [], doors: [], windows: [], stairs: [], masterWallThickness: 20 },
      })
    }
    compileRecognizedPlan(project, plan, floorId, compiledCircuits, importWarnings)
  }

  // Never DC wired straight to AC; `collectUnreadImportValues` reports what this adds.
  for (const circuit of compiledCircuits) addMissingDcConverters(project, circuit)

  if (!split) compileSupplySystem()

  const structural = validateProjectStructure(project)
  if (!structural.valid) throw new Error(structural.errors.join('\n'))
  const snapshot = buildElectricalStructureSnapshot(project)
  const errors = snapshot.diagnostics.filter(({ severity }) => severity === 'error')
  if (errors.length) throw new Error(errors.map(({ message }) => message).join('\n'))

  return {
    project,
    protectionIdByRef,
    warnings: [
      ...(importedSupply == null
        ? ['Incoming supply was not recognized; no supply devices were imported.']
        : []),
      ...importWarnings,
      ...snapshot.diagnostics
        .filter(({ severity }) => severity !== 'error')
        .map(({ message }) => message),
    ],
  }
}
