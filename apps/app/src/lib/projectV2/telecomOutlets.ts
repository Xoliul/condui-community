import {
  PROJECT_SCOPE_IDS,
  type ElementModelV2,
  type LayerModelV2,
  type ProjectV2,
  type SystemModelV2,
} from '@/types/projectV2'
import type { Point2 } from '@/types/schema'
import {
  TELECOM_ELEMENT_ID_PREFIX,
  TELECOM_LAYER_ID,
  TELECOM_OUTLET_CUSTOM_TEXT_MAX_LENGTH,
  TELECOM_OUTLET_ELEMENT_KIND,
  TELECOM_OUTLET_MAX_COUNT,
  TELECOM_SYSTEM_ID,
  isTelecomOutletMedium,
  isTelecomOutletSymbolId,
  telecomMediumForSymbolId,
  telecomSymbolIdForMedium,
  type TelecomOutletMedium,
  type TelecomOutletSymbolId,
} from './telecomOutletConstants'

/**
 * Plan-only data outlets (UTP/RJ45, coax/TV). They are `telecom.outlet` elements on the data
 * network system and the data & telecom layer: never part of the electrical discipline, the
 * one-wire diagram, circuits, validation or cable estimates.
 */

type TelecomProject = Pick<ProjectV2, 'elements' | 'systems' | 'layers'>

export interface TelecomOutlet {
  id: string
  floorId: string
  pos: Point2
  rotationDeg: number
  symbolId: TelecomOutletSymbolId
  medium: TelecomOutletMedium
  /** Number of connections in the box, 1 to 10. */
  count: number
  label?: string
  /** Own text in the box; only for the `custom` medium. */
  customText?: string
}

export interface TelecomOutletInput {
  id: string
  floorId: string
  pos: Point2
  rotationDeg?: number
  /** The library symbol; it implies the medium unless `medium` is given. */
  symbolId?: TelecomOutletSymbolId
  medium?: TelecomOutletMedium
  count?: number
  label?: string
  customText?: string
}

export interface TelecomOutletPatch {
  medium?: TelecomOutletMedium
  count?: number
  /** `null` clears the label. */
  label?: string | null
  /** Own text for the `custom` medium (trimmed, at most 8 characters); `null` clears it. */
  customText?: string | null
  rotationDeg?: number
}

export function isTelecomOutletElement(element: ElementModelV2): boolean {
  return element.kind === TELECOM_OUTLET_ELEMENT_KIND
}

/** Trims the own text and cuts it to the maximum length; empty becomes undefined. */
export function normalizeTelecomOutletCustomText(text: string | null | undefined): string | undefined {
  const trimmed = (text ?? '').trim()
  if (!trimmed) return undefined
  return Array.from(trimmed).slice(0, TELECOM_OUTLET_CUSTOM_TEXT_MAX_LENGTH).join('')
}

export function clampTelecomOutletCount(count: number | undefined): number {
  if (count == null || !Number.isFinite(count)) return 1
  return Math.min(TELECOM_OUTLET_MAX_COUNT, Math.max(1, Math.round(count)))
}

function outletFromElement(element: ElementModelV2): TelecomOutlet | null {
  if (!isTelecomOutletElement(element) || !element.floorId || element.geometry.kind !== 'point') return null
  const properties = (element.properties ?? {}) as Record<string, unknown>
  const symbolId = typeof properties.symbolId === 'string' ? properties.symbolId : ''
  if (!isTelecomOutletSymbolId(symbolId)) return null
  const label = typeof properties.label === 'string' && properties.label ? properties.label : undefined
  // An unknown or missing medium falls back to the one the symbol implies.
  const medium = isTelecomOutletMedium(properties.medium) ? properties.medium : telecomMediumForSymbolId(symbolId)
  const customText = medium === 'custom' ? normalizeTelecomOutletCustomText(properties.customText as string | undefined) : undefined
  return {
    id: element.id,
    floorId: element.floorId,
    pos: element.geometry.position,
    rotationDeg: element.geometry.rotationDeg ?? 0,
    symbolId,
    medium,
    count: clampTelecomOutletCount(typeof properties.count === 'number' ? properties.count : 1),
    ...(label ? { label } : {}),
    ...(customText ? { customText } : {}),
  }
}

/** All telecom outlets, optionally only those of one floor. */
export function queryTelecomOutlets(project: Pick<ProjectV2, 'elements'>, floorId?: string): TelecomOutlet[] {
  const outlets: TelecomOutlet[] = []
  for (const element of project.elements ?? []) {
    if (element.kind !== TELECOM_OUTLET_ELEMENT_KIND) continue
    const outlet = outletFromElement(element)
    if (outlet && (floorId == null || outlet.floorId === floorId)) outlets.push(outlet)
  }
  return outlets
}

export function getTelecomOutlet(project: Pick<ProjectV2, 'elements'>, id: string): TelecomOutlet | undefined {
  const element = project.elements?.find((item) => item.id === id && isTelecomOutletElement(item))
  return element ? outletFromElement(element) ?? undefined : undefined
}

/** Creates the data network system and the data & telecom layer when missing. Idempotent. */
export function ensureTelecomSystemAndLayer(project: Pick<ProjectV2, 'systems' | 'layers'>): void {
  if (!project.systems.some((system) => system.id === TELECOM_SYSTEM_ID)) {
    const system: SystemModelV2 = {
      id: TELECOM_SYSTEM_ID,
      scopeId: PROJECT_SCOPE_IDS.coordination,
      kind: 'data-network',
      name: 'Data network',
    }
    project.systems.push(system)
  }
  if (!project.layers.some((layer) => layer.id === TELECOM_LAYER_ID)) {
    const layer: LayerModelV2 = {
      id: TELECOM_LAYER_ID,
      scopeId: PROJECT_SCOPE_IDS.coordination,
      name: 'Data & telecom',
      kind: 'telecom',
      systemId: TELECOM_SYSTEM_ID,
      visibleByDefault: true,
      exportable: true,
    }
    project.layers.push(layer)
  }
}

/** The id a new outlet element gets for a generated unique id. */
export function telecomOutletElementId(uniqueId: string): string {
  return `${TELECOM_ELEMENT_ID_PREFIX}${uniqueId}`
}

function outletProperties(input: {
  symbolId?: TelecomOutletSymbolId
  medium?: TelecomOutletMedium
  count?: number
  label?: string
  customText?: string
}) {
  const label = input.label?.trim()
  const medium = input.medium ?? (input.symbolId ? telecomMediumForSymbolId(input.symbolId) : 'utp')
  const customText = medium === 'custom' ? normalizeTelecomOutletCustomText(input.customText) : undefined
  return {
    symbolId: telecomSymbolIdForMedium(medium),
    medium,
    count: clampTelecomOutletCount(input.count),
    ...(label ? { label } : {}),
    ...(customText ? { customText } : {}),
  }
}

/**
 * Adds an outlet (and the system and layer when it is the first one). Returns its id. The caller
 * raises `schemaVersion` (`PROJECT_V2_TELECOM_OUTLET_SCHEMA_VERSION`); this module stays free of the version logic.
 */
export function addTelecomOutlet(project: TelecomProject, input: TelecomOutletInput): string {
  ensureTelecomSystemAndLayer(project)
  project.elements.push({
    id: input.id,
    scopeId: PROJECT_SCOPE_IDS.coordination,
    kind: TELECOM_OUTLET_ELEMENT_KIND,
    floorId: input.floorId,
    systemId: TELECOM_SYSTEM_ID,
    layerId: TELECOM_LAYER_ID,
    geometry: { kind: 'point', position: { x: input.pos.x, y: input.pos.y }, rotationDeg: input.rotationDeg ?? 0 },
    properties: outletProperties(input),
  })
  return input.id
}

function findElement(project: Pick<ProjectV2, 'elements'>, id: string): ElementModelV2 | undefined {
  return project.elements.find((element) => element.id === id && isTelecomOutletElement(element))
}

/** Moves and/or rotates an outlet. Returns whether anything changed. */
export function moveTelecomOutlet(
  project: Pick<ProjectV2, 'elements'>,
  id: string,
  change: { pos?: Point2; rotationDeg?: number }
): boolean {
  const element = findElement(project, id)
  if (!element || element.geometry.kind !== 'point') return false
  let changed = false
  const geometry = element.geometry
  if (change.pos && (geometry.position.x !== change.pos.x || geometry.position.y !== change.pos.y)) {
    geometry.position = { x: change.pos.x, y: change.pos.y }
    changed = true
  }
  if (change.rotationDeg != null && (geometry.rotationDeg ?? 0) !== change.rotationDeg) {
    geometry.rotationDeg = change.rotationDeg
    changed = true
  }
  return changed
}

/** Edits medium (which also swaps the symbol), count and label. Returns whether anything changed. */
export function updateTelecomOutlet(
  project: Pick<ProjectV2, 'elements'>,
  id: string,
  patch: TelecomOutletPatch
): boolean {
  const element = findElement(project, id)
  const current = element ? outletFromElement(element) : null
  if (!element || !current) return false
  const medium = patch.medium ?? current.medium
  const next = {
    medium,
    count: patch.count != null ? clampTelecomOutletCount(patch.count) : current.count,
    label: patch.label === undefined ? current.label : (patch.label?.trim() || undefined),
    customText:
      medium !== 'custom'
        ? undefined
        : patch.customText === undefined
          ? current.customText
          : normalizeTelecomOutletCustomText(patch.customText),
  }
  let changed = false
  if (
    next.medium !== current.medium ||
    next.count !== current.count ||
    next.label !== current.label ||
    next.customText !== current.customText ||
    // A stored symbol that disagrees with the medium is rewritten to the canonical one.
    telecomSymbolIdForMedium(next.medium) !== current.symbolId
  ) {
    // Replace the whole record so no stale label or own text survives a clear.
    const { symbolId: _s, medium: _m, count: _c, label: _l, customText: _t, ...rest } = (element.properties ?? {}) as Record<string, unknown>
    element.properties = { ...rest, ...outletProperties(next) }
    changed = true
  }
  if (patch.rotationDeg != null) changed = moveTelecomOutlet(project, id, { rotationDeg: patch.rotationDeg }) || changed
  return changed
}

/** Removes outlets by id. Returns the ids that were removed. The system and layer stay. */
export function removeTelecomOutlets(project: Pick<ProjectV2, 'elements'>, ids: readonly string[]): string[] {
  const wanted = new Set(ids)
  const removed = project.elements.filter((element) => wanted.has(element.id) && isTelecomOutletElement(element)).map((element) => element.id)
  if (removed.length === 0) return []
  const gone = new Set(removed)
  for (let index = project.elements.length - 1; index >= 0; index--)
    if (gone.has(project.elements[index]!.id)) project.elements.splice(index, 1)
  return removed
}

/** Re-homes the outlets of a deleted floor onto the floor that takes over its plan content. */
export function reassignTelecomOutletsFloor(
  project: Pick<ProjectV2, 'elements'>,
  fromFloorId: string,
  toFloorId: string
): void {
  for (const element of project.elements)
    if (isTelecomOutletElement(element) && element.floorId === fromFloorId) element.floorId = toFloorId
}

/** Maps the position of every outlet on a floor (plan rescale). Rotation is unchanged. */
export function mapTelecomOutletPositions(
  project: Pick<ProjectV2, 'elements'>,
  floorId: string,
  map: (point: Point2) => Point2
): void {
  for (const element of project.elements)
    if (isTelecomOutletElement(element) && element.floorId === floorId && element.geometry.kind === 'point')
      element.geometry.position = map(element.geometry.position)
}

/** Copies outlets at an offset of the originals. Returns the new ids, in input order. */
export function duplicateTelecomOutlets(
  project: TelecomProject,
  ids: readonly string[],
  offset: Point2,
  newId: () => string
): string[] {
  const created: string[] = []
  for (const id of ids) {
    const outlet = getTelecomOutlet(project, id)
    if (!outlet) continue
    created.push(
      addTelecomOutlet(project, {
        id: telecomOutletElementId(newId()),
        floorId: outlet.floorId,
        pos: { x: outlet.pos.x + offset.x, y: outlet.pos.y + offset.y },
        rotationDeg: outlet.rotationDeg,
        medium: outlet.medium,
        count: outlet.count,
        label: outlet.label,
        customText: outlet.customText,
      })
    )
  }
  return created
}
