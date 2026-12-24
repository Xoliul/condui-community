import { electricalPlaceSymbol } from '@/lib/commands/project/commands/electricalPlaceSymbol'
import type { PanelDropPlacement } from '@/lib/commands/project/panelDropPlacement'
import { circuitAcceptsTrunkSwitch } from '@/lib/eendraad/circuitTrunkSwitch'
import { getWireDomainAtDropTarget } from '@/lib/eendraad/dropWireDomain'
import { hasOneWireRisers } from '@/lib/eendraad/oneWireRisers'
import { isTerminalPanelFeederCircuit } from '@/lib/eendraad/panelSupplyLink'
import type { DropTarget } from '@/lib/layout/findDropTarget'
import { isHorizontalDomoticaPreset } from '@/lib/library/libraryPresets'
import { collectCircuits, getLastAssignableCircuit } from '@/lib/panel/panelTree'
import { PROTECTION_SYMBOL_IDS } from '@/lib/protectionKind'
import {
  canDropModularSocketOnPanel,
  findPreferredModularSocketCircuit,
  findPreferredModularSocketProtection,
  isModularSocketLibraryId,
} from '@/lib/socket/modularSocket'
import type { ProjectV2 } from '@/types/projectV2'
import type { Circuit, Panel, ProtectionDevice } from '@/types/schema'

/** The `electrical.placeSymbol` input for a library symbol dropped on a board in the panel view. */
export interface PanelLibraryDropIntent {
  symbolId: string
  searchPreset?: string
  target: DropTarget
  panelGrid?: PanelDropPlacement
  label: string
}

export interface PanelLibraryDropRequest {
  panel: Panel
  symbolId: string
  searchPreset?: string
  /** The protection module under the pointer. */
  hitProtectionId?: string
  row: number
  col: number
}

/** Protections a device can be dropped on to join their circuit; the rest count as the board. */
const BREAKER_TYPES: ReadonlySet<ProtectionDevice['type']> = new Set(['MCB', 'RCBO', 'FUSE'])

/** Devices that hang in a circuit of the board and show at the dropped position. */
const CIRCUIT_MODULE_SYMBOLS = new Set(['transformer', 'relay', 'domotica'])

/** Whether a library symbol always joins a circuit of the board it is dropped on. */
export const isCircuitModuleLibrarySymbol = (symbolId: string): boolean =>
  CIRCUIT_MODULE_SYMBOLS.has(symbolId)

function protectionOfCircuit(panel: Panel, circuit: Circuit): ProtectionDevice | undefined {
  return panel.protections.find((protection) =>
    protection.circuits?.some((candidate) => candidate.id === circuit.id)
  )
}

function circuitTarget(panel: Panel, circuit: Circuit, symbolId: string): DropTarget {
  const target: DropTarget = { type: 'circuit', panelId: panel.id, circuitId: circuit.id }
  // A domotica module starts a row of its own. A transformer or relay goes in series under
  // all rows, after the devices already there.
  if (symbolId === 'domotica') return target
  return {
    ...target,
    circuitTrunkSegmentIndex: (circuit.trunkDevices ?? []).filter(
      (device) => !device.trunkPosition
    ).length,
  }
}

/** A circuit that only feeds a sub-board takes no other devices. */
function isDedicatedFeeder(panel: Panel, circuit: Circuit): boolean {
  const protection = protectionOfCircuit(panel, circuit)
  return !!protection && isTerminalPanelFeederCircuit(protection, circuit)
}

/** Rules for which the command would silently place nothing, or something else. */
function circuitTakesModule(
  project: ProjectV2,
  panel: Panel,
  circuit: Circuit,
  symbolId: string,
  searchPreset: string | undefined
): boolean {
  if (isDedicatedFeeder(panel, circuit) || circuit.supplySource) return false
  // A horizontal module ends its line, so no child circuit can follow it.
  if (isHorizontalDomoticaPreset(symbolId, searchPreset) && circuit.subCircuitIds?.length)
    return false
  if (symbolId === 'relay') return circuitAcceptsTrunkSwitch(circuit)
  if (symbolId === 'transformer')
    return (
      !hasOneWireRisers(circuit) &&
      getWireDomainAtDropTarget(circuitTarget(panel, circuit, symbolId), project, {
        getCircuitById: () => circuit,
      }) === 'AC'
    )
  return true
}

/**
 * The circuits a module may go to, in order of preference: those of the breaker it is dropped
 * on, otherwise the board's circuits from last to first, breaker circuits before the others.
 * Only the first circuit that can carry the module at all is used.
 */
function moduleCircuits(panel: Panel, hitProtectionId: string | undefined): Circuit[] {
  const hit = panel.protections.find((protection) => protection.id === hitProtectionId)
  if (hit && BREAKER_TYPES.has(hit.type) && hit.circuits?.length) return [...hit.circuits].reverse()
  const circuits = collectCircuits(panel).reverse()
  const typeOf = (circuit: Circuit) => protectionOfCircuit(panel, circuit)?.type
  return [
    ...circuits.filter((circuit) => BREAKER_TYPES.has(typeOf(circuit)!)),
    ...circuits.filter((circuit) => {
      const type = typeOf(circuit)
      return !type || (!BREAKER_TYPES.has(type) && type !== 'SPD' && type !== 'MAIN_SWITCH')
    }),
  ]
}

function buildIntent(
  project: ProjectV2,
  { panel, symbolId, searchPreset, hitProtectionId, row, col }: PanelLibraryDropRequest
): PanelLibraryDropIntent | null {
  const intent = (
    target: DropTarget,
    label: string,
    panelGrid?: Omit<PanelDropPlacement, 'scope' | 'row' | 'col'> | null
  ): PanelLibraryDropIntent => ({
    symbolId,
    searchPreset,
    target,
    label,
    ...(panelGrid === null ? {} : { panelGrid: { scope: 'main', row, col, ...panelGrid } }),
  })
  const hit = panel.protections.find((protection) => protection.id === hitProtectionId)

  if ((PROTECTION_SYMBOL_IDS as readonly string[]).includes(symbolId)) {
    const parentCircuitId = hit?.circuits?.[0]?.id
    return intent(
      { type: 'mainBus', panelId: panel.id },
      'place protection from library',
      parentCircuitId ? { parentCircuitId } : {}
    )
  }
  if (CIRCUIT_MODULE_SYMBOLS.has(symbolId)) {
    const circuit = moduleCircuits(panel, hitProtectionId).find((candidate) =>
      circuitTakesModule(project, panel, candidate, symbolId, searchPreset)
    )
    if (!circuit) return null
    return intent(circuitTarget(panel, circuit, symbolId), 'place module from library')
  }
  if (symbolId === 'energy_meter') {
    const circuit =
      (hit && BREAKER_TYPES.has(hit.type) ? hit.circuits?.at(-1) : undefined) ??
      getLastAssignableCircuit(panel)
    // A direct trunk feeder is the one feeder that does take a meter.
    const direct = circuit && protectionOfCircuit(panel, circuit)?.directTrunkFeeder
    if (!circuit || (!direct && isDedicatedFeeder(panel, circuit))) return null
    const target: DropTarget = {
      type: 'circuit',
      panelId: panel.id,
      circuitId: circuit.id,
      circuitTrunkSegmentIndex: 0,
    }
    return intent(target, 'place meter from library')
  }
  if (symbolId === 'terminal_strip') {
    const circuit = getLastAssignableCircuit(panel)
    if (!circuit || isDedicatedFeeder(panel, circuit)) return null
    const target: DropTarget = {
      type: 'circuit',
      panelId: panel.id,
      circuitId: circuit.id,
      circuitTrunkSegmentIndex: 0,
    }
    return intent(target, 'drop symbol from library onto panel', null)
  }
  if (symbolId === 'inverter') {
    if (!panel.isMain) return null
    const target: DropTarget = { type: 'supplyWire', panelId: panel.id, supplyFeedScope: 'root' }
    return intent(target, 'drop symbol from library onto panel', null)
  }
  if (isModularSocketLibraryId(symbolId)) {
    if (!canDropModularSocketOnPanel(panel)) return null
    const protection = findPreferredModularSocketProtection(panel, hit)
    if (!protection) return null
    const circuit = findPreferredModularSocketCircuit(panel, protection)
    return intent(
      circuit
        ? { type: 'circuit', panelId: panel.id, circuitId: circuit.id }
        : { type: 'mainBus', panelId: panel.id },
      'place modular socket from library',
      circuit ? {} : { ensureCircuitForProtectionId: protection.id }
    )
  }
  return null
}

/**
 * What a library drop on a board does, or null when it would place nothing. Hover and drop both
 * use this, so a valid ghost always places the symbol.
 */
export function resolvePanelLibraryDrop(
  project: ProjectV2,
  request: PanelLibraryDropRequest
): PanelLibraryDropIntent | null {
  const intent = buildIntent(project, request)
  if (!intent) return null
  const { label: _label, ...input } = intent
  return electricalPlaceSymbol.check(project, input).ok ? intent : null
}
