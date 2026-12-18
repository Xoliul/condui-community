import type { Circuit, Panel } from '@/types/schema'
import {
  PROJECT_V2_BACKUP_TAP_SCHEMA_VERSION,
  PROJECT_V2_FED_PROTECTION_SCHEMA_VERSION,
  PROJECT_V2_FORK_SCHEMA_VERSION,
  PROJECT_V2_PARALLEL_SCHEMA_VERSION,
  PROJECT_V2_RISER_DEVICE_SCHEMA_VERSION,
  PROJECT_V2_RISER_SCHEMA_VERSION,
  PROJECT_V2_SCHEMA_VERSION,
  PROJECT_V2_TELECOM_OUTLET_SCHEMA_VERSION,
  type ProjectV2,
  type ProjectV2SchemaVersion,
} from '@/types/projectV2'
import { isSupplyTapsPanel } from '@/lib/supplyTaps/virtualPanel'
import { hasRiserCircuitMidTrunkDevice } from '@/lib/eendraad/trunkDeviceStems'
import { TELECOM_OUTLET_ELEMENT_KIND } from '@/lib/projectV2/telecomOutletConstants'
import { isDrawnHorizontalDomotica } from '@/lib/layout/domoticaHorizontalGeometry'

/**
 * Current schema versions, oldest first. A document is written at the lowest version whose readers
 * understand all of its content, and the version never goes down again once raised.
 */
export const CURRENT_PROJECT_V2_SCHEMA_VERSIONS: readonly ProjectV2SchemaVersion[] = [
  PROJECT_V2_SCHEMA_VERSION,
  PROJECT_V2_FORK_SCHEMA_VERSION,
  PROJECT_V2_RISER_SCHEMA_VERSION,
  PROJECT_V2_RISER_DEVICE_SCHEMA_VERSION,
  PROJECT_V2_BACKUP_TAP_SCHEMA_VERSION,
  PROJECT_V2_PARALLEL_SCHEMA_VERSION,
  PROJECT_V2_FED_PROTECTION_SCHEMA_VERSION,
  PROJECT_V2_TELECOM_OUTLET_SCHEMA_VERSION,
]

export function isCurrentProjectV2SchemaVersion(value: unknown): value is ProjectV2SchemaVersion {
  return CURRENT_PROJECT_V2_SCHEMA_VERSIONS.includes(value as ProjectV2SchemaVersion)
}

function rank(version: unknown): number {
  return CURRENT_PROJECT_V2_SCHEMA_VERSIONS.indexOf(version as ProjectV2SchemaVersion)
}

/** The higher of two versions; an unknown value loses against a known one. */
export function maxSchemaVersion<T extends string | undefined>(a: T, b: T): T {
  return rank(b) > rank(a) ? b : a
}

const HIGHEST_RANK = CURRENT_PROJECT_V2_SCHEMA_VERSIONS.length - 1

const RISER_RANK = 2
const RISER_DEVICE_RANK = 3
const BACKUP_TAP_RANK = 4
const PARALLEL_RANK = 5
const FED_PROTECTION_RANK = 6
const TELECOM_OUTLET_RANK = 7

function circuitRequiredRank(circuit: Circuit): number {
  // The address of a module output that has (or had) a circuit of its own: a 2.8.0 reader would drop it.
  if (circuit.endpoints.some((endpoint) => endpoint.domoticaProps?.endpointOutputWires?.some((wire) => wire?.channel != null || wire?.groups?.length))) return FED_PROTECTION_RANK
  // Contacts in parallel: a 2.7.0 reader would draw the leg as a stray root row.
  if (circuit.branches?.some((branch) => branch.parallelTo)) return PARALLEL_RANK
  // A fuse or breaker on a domotica output (an endpoint with `protectionProps`): an older reader would draw it as a load.
  // The same for a leg after a junction on an output: an older reader would draw it in series.
  if (circuit.endpoints.some((endpoint) => endpoint.protectionProps || endpoint.domoticaChildProps?.fork)) return RISER_DEVICE_RANK
  // A module nested under a horizontal module (any depth): an older reader refuses or garbles that drawing.
  if (circuit.endpoints.some((endpoint) => endpoint.symbol === 'domotica' && endpoint.domoticaChildProps &&
    isDrawnHorizontalDomotica(endpoint, circuit.endpoints))) return RISER_DEVICE_RANK
  let required = circuit.sectionWireOverrides?.some((entry) => (entry.riserStem ?? 0) > 0) ? RISER_RANK : 0
  for (const branch of circuit.branches ?? []) {
    if ((branch.stem ?? 0) > 0) required = Math.max(required, RISER_RANK)
    else if (branch.forkFrom || branch.keepEmpty) required = Math.max(required, 1)
  }
  // Forks or risers on a circuit with a domotica module: a reader up to 2.5.0 treats such a circuit as unsupported.
  if (required >= 1 && circuit.endpoints.some((endpoint) => endpoint.symbol === 'domotica')) return RISER_DEVICE_RANK
  // Risers plus a device between rows (or on a riser): a 2.5.0 reader would draw it on the shared part.
  return required >= RISER_RANK && hasRiserCircuitMidTrunkDevice(circuit) ? RISER_DEVICE_RANK : required
}

/** The lowest current schema version whose readers understand everything in `project`. */
export function getRequiredSchemaVersion(project: ProjectV2): ProjectV2SchemaVersion {
  let required = 0
  // Plan-only data outlets live in `project.elements`; a 2.9.0 reader would drop them.
  if (project.elements?.some((element) => element.kind === TELECOM_OUTLET_ELEMENT_KIND)) required = TELECOM_OUTLET_RANK
  const pending: Panel[] = [...(project.disciplines.electrical?.panels ?? [])]
  for (let index = 0; index < pending.length; index++) {
    const panel = pending[index]!
    if (isSupplyTapsPanel(panel)) {
      const taps = [...panel.protections, ...panel.circuits]
      const onBackup = taps.some((item) => item.supplyTap?.leg === 'converter-backup')
      required = Math.max(required, onBackup ? BACKUP_TAP_RANK : RISER_RANK)
    }
    for (const circuit of panel.circuits) required = Math.max(required, circuitRequiredRank(circuit))
    for (const protection of panel.protections) {
      // A protection fed from a module output: a 2.8.0 reader would draw it on the main bus.
      if (protection.feedFrom) required = Math.max(required, FED_PROTECTION_RANK)
      for (const circuit of protection.circuits ?? []) required = Math.max(required, circuitRequiredRank(circuit))
    }
    if (required === HIGHEST_RANK) break
    pending.push(...(panel.subPanels ?? []))
  }
  return CURRENT_PROJECT_V2_SCHEMA_VERSIONS[required]!
}

/** Raises `project.schemaVersion` to at least `version`; never lowers it. */
export function raiseSchemaVersion(project: { schemaVersion: ProjectV2SchemaVersion }, version: ProjectV2SchemaVersion): void {
  project.schemaVersion = maxSchemaVersion(project.schemaVersion, version)
}

/** Whether the stored version is already at least what the content needs (cheap on the common path). */
export function hasSufficientSchemaVersion(project: ProjectV2): boolean {
  return project.schemaVersion === CURRENT_PROJECT_V2_SCHEMA_VERSIONS[HIGHEST_RANK] ||
    rank(project.schemaVersion) >= rank(getRequiredSchemaVersion(project))
}
