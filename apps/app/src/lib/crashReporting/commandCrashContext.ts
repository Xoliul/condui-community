type DiagnosticValue = string | number | boolean
type DiagnosticContext = Record<string, DiagnosticValue>

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined
}

function addValue(context: DiagnosticContext, key: string, value: unknown): void {
  if (typeof value === 'string' && value.length > 0) context[key] = value.slice(0, 120)
  else if (typeof value === 'number' && Number.isFinite(value)) context[key] = value
  else if (typeof value === 'boolean') context[key] = value
}

function addFields(
  context: DiagnosticContext,
  source: Record<string, unknown> | undefined,
  fields: readonly (readonly [sourceKey: string, contextKey: string])[],
): void {
  if (!source) return
  for (const [sourceKey, contextKey] of fields) addValue(context, contextKey, source[sourceKey])
}

const DROP_TARGET_FIELDS = [
  ['type', 'targetType'],
  ['panelId', 'panelId'],
  ['circuitId', 'circuitId'],
  ['protectionId', 'protectionId'],
  ['endpointId', 'endpointId'],
  ['branchId', 'branchId'],
  ['branchInsertIndex', 'branchInsertIndex'],
  ['branchDeviceInsertIndex', 'branchDeviceInsertIndex'],
  ['supplyDeviceInsertIndex', 'supplyDeviceInsertIndex'],
  ['supplyFeedScope', 'supplyFeedScope'],
  ['supplyConverterDcBranch', 'supplyConverterDcBranch'],
  ['supplyConverterDcConnectionIndex', 'supplyConverterDcConnectionIndex'],
  ['busSectionId', 'busSectionId'],
  ['dcBusId', 'dcBusId'],
] as const

const SEMANTIC_TARGET_FIELDS = [
  ['kind', 'targetType'],
  ['panelId', 'panelId'],
  ['circuitId', 'circuitId'],
  ['protectionId', 'protectionId'],
  ['endpointId', 'endpointId'],
  ['branchId', 'branchId'],
  ['afterEndpointId', 'afterEndpointId'],
  ['afterProtectionId', 'afterProtectionId'],
  ['afterCircuitId', 'afterCircuitId'],
  ['trunkDeviceId', 'trunkDeviceId'],
  ['scope', 'supplyFeedScope'],
  ['afterDeviceId', 'afterDeviceId'],
  ['busDeviceId', 'busDeviceId'],
  ['converterId', 'converterId'],
  ['connectionIndex', 'connectionIndex'],
] as const

/** Extracts only stable placement identifiers and enums; omits user text and canvas coordinates. */
export function getCommandCrashContext(
  commandId: string,
  rawInput: unknown,
): DiagnosticContext | undefined {
  const input = asRecord(rawInput)
  if (!input) return undefined

  const context: DiagnosticContext = {}
  if (commandId === 'plan.placeSymbol') {
    addValue(context, 'surface', 'situation_plan')
    addValue(context, 'symbolId', input.symbolId)
    addValue(context, 'floorId', input.floorId)
    const circuit = asRecord(input.circuit)
    if (circuit) {
      addValue(context, 'targetType', circuit.mode === 'existing' ? 'existing_circuit' : 'new_circuit')
      addValue(context, 'panelId', input.panelId)
      if (circuit.mode === 'existing') addValue(context, 'circuitId', circuit.circuitId)
    } else if (input.symbolId === 'panel_distribution') {
      addValue(context, 'targetType', 'panel_position')
    }
  } else if (commandId === 'electrical.placeSymbol') {
    addValue(
      context,
      'surface',
      input.planPlacement || input.sitplan
        ? 'situation_plan'
        : input.panelGrid
          ? 'panel'
          : 'one_wire',
    )
    addValue(context, 'symbolId', input.symbolId)
    addValue(context, 'presetId', input.searchPreset)
    const planPlacement = asRecord(input.planPlacement)
    const sitplan = asRecord(input.sitplan)
    addValue(context, 'floorId', planPlacement?.floorId ?? sitplan?.activeFloorId)

    const destination = asRecord(input.destination)
    if (destination) addFields(context, destination, SEMANTIC_TARGET_FIELDS)
    const target = asRecord(input.target)
    if (target) addFields(context, target, DROP_TARGET_FIELDS)

    const panelGrid = asRecord(input.panelGrid)
    if (panelGrid) {
      addValue(context, 'panelGridScope', panelGrid.scope)
      addValue(context, 'panelGridRow', panelGrid.row)
      addValue(context, 'panelGridColumn', panelGrid.col)
      addValue(context, 'parentCircuitId', panelGrid.parentCircuitId)
      addValue(context, 'ensureCircuitForProtectionId', panelGrid.ensureCircuitForProtectionId)
    }
  }

  return Object.keys(context).length > 0 ? context : undefined
}
