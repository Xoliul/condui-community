import type { JunctionAsset, TerminalRail, TerminalShape } from './junction'
import type {
  CableSpec,
  Floor,
  Frame,
  ImportedPlanAsset,
  Installation,
  Note,
  Panel,
  PlanWiringModel,
  Point2,
  ProjectMetadata,
  QuarantinedItem,
  WireSegment,
} from './schema'
import type { ViewportLayout } from './ui'
import type { AuxiliaryElectricalEnclosure, OffGridSupplyAssembly } from './supplyAssembly'

export const PROJECT_V2_SCHEMA_VERSION = '2.3.0' as const
/** Fork-bearing projects require readers that understand endpoint attachments. */
export const PROJECT_V2_FORK_SCHEMA_VERSION = '2.4.0' as const

/** Manual risers and supply taps: readers of 2.4.0 know forks only and would silently flatten them. */
export const PROJECT_V2_RISER_SCHEMA_VERSION = '2.5.0' as const

/** Risers on a circuit that also has a device between the rows of its trunk: 2.5.0 readers would draw it on the shared part. */
export const PROJECT_V2_RISER_DEVICE_SCHEMA_VERSION = '2.6.0' as const

/** Supply taps on an inverter's backup line: a 2.6.0 reader would move them to the grid side on load. */
export const PROJECT_V2_BACKUP_TAP_SCHEMA_VERSION = '2.7.0' as const

/** Contacts in parallel (a leg branch with `parallelTo`): a 2.7.0 reader would draw the leg as a stray root row. */
export const PROJECT_V2_PARALLEL_SCHEMA_VERSION = '2.8.0' as const

/** A protection fed from a domotica module output (`feedFrom`): a 2.8.0 reader would draw it on the main bus. */
export const PROJECT_V2_FED_PROTECTION_SCHEMA_VERSION = '2.9.0' as const

/** Plan-only telecom outlets (`telecom.outlet` elements): a 2.9.0 reader would not know them and would drop them on save. */
export const PROJECT_V2_TELECOM_OUTLET_SCHEMA_VERSION = '2.10.0' as const

export type ProjectV2SchemaVersion =
  | typeof PROJECT_V2_SCHEMA_VERSION
  | typeof PROJECT_V2_FORK_SCHEMA_VERSION
  | typeof PROJECT_V2_RISER_SCHEMA_VERSION
  | typeof PROJECT_V2_RISER_DEVICE_SCHEMA_VERSION
  | typeof PROJECT_V2_BACKUP_TAP_SCHEMA_VERSION
  | typeof PROJECT_V2_PARALLEL_SCHEMA_VERSION
  | typeof PROJECT_V2_FED_PROTECTION_SCHEMA_VERSION
  | typeof PROJECT_V2_TELECOM_OUTLET_SCHEMA_VERSION

export const PROJECT_SCOPE_IDS = {
  sharedBuilding: 'shared-building',
  electrical: 'electrical',
  coordination: 'coordination',
} as const

export type BuiltInProjectScopeId = (typeof PROJECT_SCOPE_IDS)[keyof typeof PROJECT_SCOPE_IDS]
export type ProjectScopeKindV2 = 'shared-building' | 'discipline' | 'coordination' | 'custom'
export type ProjectScopeLifecycleStatusV2 = 'active' | 'locked' | 'archived'

export interface ProjectScopeManifestEntryV2 {
  id: string
  kind: ProjectScopeKindV2
  discipline?: keyof DisciplineModelsV2 | 'custom'
  status: ProjectScopeLifecycleStatusV2
  systemIds: string[]
  layerIds: string[]
  viewIds: string[]
  assetIds: string[]
}

export interface ProjectCollaborationManifestV2 {
  version: number
  scopes: ProjectScopeManifestEntryV2[]
  /** Reserved compatibility data preserved without interpretation. */
  contributions?: Record<string, unknown>[]
}

export type ProjectScopeContributionV2 = Record<string, unknown>

/** Boundary used by storage adapters for native discipline payloads. */
export interface ProjectScopePayloadV2<TDocument = unknown> {
  scopeId: string
  kind: ProjectScopeKindV2
  discipline?: keyof DisciplineModelsV2 | 'custom'
  document: TDocument
}

export interface ProjectV2Meta {
  id: string
  name: string
  createdAt: string
  updatedAt: string
  /** Historical snapshot retained when this independent project was seeded from a cloud template. */
  origin?: ProjectTemplateOriginV2
  locale?: string
  yearOfConstruction?: number
  installDateColors?: ProjectMetadata['installDateColors']
  meterEanCode?: string
  lastActiveFloorId?: string
  lastActivePanelId?: string
  lastViewportLayout?: ViewportLayout
  planFloorOverlayVisibleByBaseFloorId?: Record<string, string[]>
  protectionCreationTemplates?: ProjectMetadata['protectionCreationTemplates']
  /** Optional names of domotics group addresses and functions. */
  controlGroupNames?: ProjectMetadata['controlGroupNames']
  customer?: ProjectMetadata['customer']
  inspectionAgency?: ProjectMetadata['inspectionAgency']
  showInspectionAgencyInInfoBlock?: ProjectMetadata['showInspectionAgencyInInfoBlock']
  showConduiBranding?: boolean
  installerHeading?: string
  installerOverride?: ProjectMetadata['installerOverride']
  importSources?: ProjectMetadata['importSources']
}

export interface ProjectTemplateOriginV2 {
  kind: 'template'
  templateId: string
  templateName: string
  templateRevisionId: string
  seededAt: string
}

export type GeographicCrsV2 = 'EPSG:4326'

export interface GeoPointV2 {
  latitude: number
  longitude: number
  altitudeM?: number
  crs: GeographicCrsV2
}

export interface GeoPolygonV2 {
  crs: GeographicCrsV2
  points: GeoPointV2[]
}

export type GeocodingProviderV2 = 'google' | 'mapbox' | 'geoapify' | 'osm' | 'manual' | 'custom'

export type GeocodingAccuracyV2 = 'rooftop' | 'parcel' | 'street' | 'city' | 'manual'

export interface SiteGeocodingV2 {
  provider: GeocodingProviderV2
  providerPlaceId?: string
  resolvedAt: string
  formattedAddress?: string
  confidence?: number
  accuracy?: GeocodingAccuracyV2
}

export interface ParcelV2 {
  id: string
  source?: string
  geometry: GeoPolygonV2
  properties?: Record<string, unknown>
}

export interface MapAlignmentV2 {
  provider?: GeocodingProviderV2
  mapType?: 'roadmap' | 'satellite' | 'hybrid' | 'terrain' | 'custom'
  center?: GeoPointV2
  zoom?: number
  bearingDeg?: number
  pitchDeg?: number
  capturedAt?: string
}

export interface SiteModelV2 {
  address?: Installation['address']
  geocoding?: SiteGeocodingV2
  location?: GeoPointV2
  parcels?: ParcelV2[]
  mapAlignment?: MapAlignmentV2
}

export interface BuildingModelV2 {
  id?: string
  name?: string
  /** Shared plan calibration used by every floor in the building. */
  planScale?: Floor['scale']
  floors: FloorV2[]
  spaces?: SpaceV2[]
  footprint?: BuildingFootprintV2
  georeference?: BuildingGeoreferenceV2
}

export interface BuildingFootprintV2 {
  geometry: GeoPolygonV2
  source?: 'manual' | 'map' | 'cad' | 'government-data' | 'import'
}

export interface BuildingGeoreferenceControlPointV2 {
  id: string
  local: Point2
  geo: GeoPointV2
  label?: string
}

export interface BuildingGeoreferenceV2 {
  crs: GeographicCrsV2
  method: 'origin-rotation-scale' | 'control-points'
  origin: {
    local: Point2
    geo: GeoPointV2
  }
  trueNorthDeg: number
  scale: {
    metersPerCanvasUnit: number
  }
  controlPoints?: BuildingGeoreferenceControlPointV2[]
}

export interface FloorV2 {
  id: string
  name: string
  elevationMm?: number
  heightMm?: number
  planAssetId?: string
  processedPlanAssetId?: string
  scale?: Floor['scale']
  planScaleNeedsCalibration?: boolean
  planImageOffset?: Point2
  planImageRotationDeg?: number
  planImageOpacity?: number
  sitplanSymbolSizeCm?: number
  sitplanSymbolScale?: number
  hiddenSitplanElementIds?: string[]
  georeferenceOverride?: BuildingGeoreferenceV2
  trikPlanReference?: Floor['trikPlanReference']
}

export interface SpaceV2 {
  id: string
  floorId: string
  name?: string
  geometryElementId?: string
}

export type SystemKindV2 =
  | 'building'
  | 'electrical'
  | 'telecom'
  | 'data-network'
  | 'cold-water'
  | 'hot-water'
  | 'wastewater'
  | 'heating'
  | 'hvac'
  | 'gas'
  | 'solar'
  | 'security'
  | 'annotation'
  | 'custom'

export interface SystemModelV2 {
  id: string
  scopeId?: string
  kind: SystemKindV2
  name: string
}

export type LayerKindV2 =
  | 'base-plan'
  | 'annotation'
  | 'building'
  | 'electrical'
  | 'telecom'
  | 'sanitary'
  | 'heating'
  | 'hvac'
  | 'custom'

export interface LayerModelV2 {
  id: string
  scopeId?: string
  name: string
  kind: LayerKindV2
  systemId?: string
  floorId?: string
  color?: string
  visibleByDefault?: boolean
  locked?: boolean
  exportable?: boolean
  /** Optional construction/renovation phase represented by a chronology event. */
  chronologyEventId?: string
  /** Visual role inside a phase; does not grant edit authority. */
  phaseRole?: 'existing' | 'demolition' | 'new' | 'temporary'
}

export type GeometryModelV2 =
  | {
      kind: 'point'
      position: Point2
      rotationDeg?: number
      scale?: number
      zMm?: number
    }
  | {
      kind: 'polyline'
      points: Point2[]
      zStartMm?: number
      zEndMm?: number
    }
  | {
      kind: 'polygon'
      points: Point2[]
      zMm?: number
    }
  | {
      kind: 'rect'
      position: Point2
      width: number
      height: number
      rotationDeg?: number
      zMm?: number
    }

export interface ClassificationV2 {
  eendraKind?: string
  ifcType?: string
  customType?: string
}

export interface SourceReferenceV2 {
  kind: 'v1' | 'import' | 'external'
  id: string
  path?: string
}

export interface ElementModelV2 {
  id: string
  scopeId?: string
  kind: string
  name?: string
  floorId?: string
  spaceId?: string
  systemId?: string
  layerId?: string
  geometry: GeometryModelV2
  properties?: Record<string, unknown>
  classification?: ClassificationV2
  sourceRefs?: SourceReferenceV2[]
  createdAt?: string
  updatedAt?: string
  introducedByEventId?: string
  retiredByEventId?: string
}

export type RelationshipKindV2 =
  | 'contains'
  | 'hosts'
  | 'electrical-circuit'
  | 'control'
  | 'data-link'
  | 'pipe-flow'
  | 'duct-flow'
  | 'supply-return'
  | 'feeds'
  | 'replaces'
  | 'splits-into'
  | 'merges-into'
  | 'legacy-ref'
  | 'custom'

export interface RelationshipModelV2 {
  id: string
  scopeId?: string
  kind: RelationshipKindV2
  fromElementId: string
  toElementId: string
  systemId?: string
  properties?: Record<string, unknown>
}

export type ViewKindV2 = 'floor-plan' | 'one-wire' | 'panel-board' | 'export-sheet'

export interface ViewModelV2 {
  id: string
  scopeId?: string
  kind: ViewKindV2
  name: string
  floorId?: string
  panelId?: string
  visibleLayerIds?: string[]
  hiddenElementIds?: string[]
  camera?: {
    zoom: number
    pan: Point2
  }
}

export type AssetKindV2 =
  | 'floorplan-source'
  | 'floorplan-processed'
  | 'floorplan-vector'
  | 'installer-logo'
  | 'installer-signature'
  | 'import-source'
  | 'document'
  | 'other'

/**
 * Metadata of an attached project document (`kind: 'document'`). A document either carries its
 * own payload in `dataUrl`, or annotates another project asset named by `sourceAssetId`.
 */
/** One row of a generated external influences table (AREI Book 1, 2.10). */
export interface ExternalInfluenceRoomV2 {
  id: string
  name: string
  /** Selected class numbers per two-letter parameter code (e.g. `AD: [4]`, `AL: [1, 2]`). */
  classes: Record<string, number[]>
  publiclyAccessible: boolean
}

/**
 * The calculation's own source input. The source itself comes from the drawing (connection
 * current, supply transformer); a fault level declared by the grid operator overrides it.
 */
export interface ShortCircuitSourceV2 {
  kind: 'grid'
  declaredIk3Ka?: number
}

/** An issued revision: a frozen copy of the calculation, never changed afterwards. */
export interface ShortCircuitRevisionV2 {
  id: string
  /** Revision letter shown on the document, A, B, … */
  index: string
  issuedAt: string
  description?: string
  /** The calculation report at issue time (`ShortCircuitReport` in `lib/shortCircuit`). */
  report: Record<string, unknown>
}

export interface ShortCircuitDocumentV2 {
  version: 1
  source?: ShortCircuitSourceV2
  revisions?: ShortCircuitRevisionV2[]
}

/** Native scan documents are independent assets; binary/JSON payloads live in dataUrl. */
export interface RoomScanDocumentMetadataV2 {
  version: 1
  kind: 'model' | 'placements'
  scanId: string
  floorId: string
  roomName: string
  relatedDocumentId?: string
}

export interface ProjectDocumentMetadataV2 {
  name?: string
  category?: string
  includeInExport?: boolean
  /** 1-based pages that go along with the export; all pages when absent. */
  exportPages?: number[]
  links?: Array<{ type: string; id: string; label?: string }>
  addedAt?: string
  sourceAssetId?: string
  /** Hosted team projects: the team library document this upload was copied from. */
  teamDocumentId?: string
  /** A table created in the editor; such a document has no file payload. */
  externalInfluences?: { rooms: ExternalInfluenceRoomV2[] }
  /**
   * Hosted short-circuit calculation: its own inputs and issued revisions. Results are derived
   * live from the project; only issued revisions keep a frozen copy. Readers preserve it as is.
   */
  shortCircuit?: ShortCircuitDocumentV2
  roomScan?: RoomScanDocumentMetadataV2
  /**
   * Settings of a document every project derives live (the cable schedule, the domotica address
   * table); such an entry has no payload and only carries the export choice.
   */
  builtIn?: 'cableSchedule' | 'controlAddresses'
  /**
   * A scanned one-wire page shown as a reference on the one-wire canvas. Absent when the
   * document is not shown there; removing it from the one-wire keeps the document.
   */
  oneWire?: OneWireReferenceV2
}

/** Where one page of a reference document sits on the one-wire canvas. */
export interface OneWireReferencePlacementV2 {
  /** Top-left corner in one-wire canvas units. */
  x: number
  y: number
  /** Displayed width in canvas units; the page keeps its aspect ratio. */
  width: number
}

/** Placement and display of a reference document (image or PDF) on the one-wire canvas. */
export interface OneWireReferenceV2 {
  /**
   * Placement per 1-based page number (`"1"` for an image). Pages without one are placed
   * automatically: next to the document's placed pages, otherwise above the diagram.
   */
  placements?: Record<string, OneWireReferencePlacementV2>
  /** Pages taken off the one-wire; every other page is shown. */
  hiddenPages?: number[]
  /** @deprecated Early placement of an image; read as page 1 when `placements` lacks it. */
  x?: number
  y?: number
  width?: number
  /**
   * Enhancement strengths from 0 to 2, the same values the Vision Service's page enhancement
   * takes (levels stretch and high-pass); 1 when absent. Both 0 draws the page as stored.
   */
  levels?: number
  highPass?: number
  /** 10 to 100 percent (default 35). */
  opacity?: number
  /** Drop the paper and adapt the ink to the canvas theme (default false). */
  blend?: boolean
}

export interface AssetModelV2 {
  id: string
  /** Floor-plan assets are shared-building by definition; other assets declare their scope here. */
  scopeId?: string
  kind: AssetKindV2
  sourceName?: string
  mimeType?: string
  dataUrl?: string
  svgContent?: string
  width?: number
  height?: number
  pageIndex?: number
  pageCount?: number
  crop?: ImportedPlanAsset['crop']
  darkModeAware?: boolean
  /** Vector floor plans: draw in greyscale; `svgContent` keeps its colours. */
  grayscale?: boolean
  sizeBytes?: number
  document?: ProjectDocumentMetadataV2
  legacy?: ImportedPlanAsset
}

export interface ElectricalDeviceV2 {
  id: string
  elementIds: string[]
  legacyEndpointId: string
  circuitId?: string
  panelId?: string
  symbol?: string
  type: string
  properties?: Record<string, unknown>
}

export interface OneWireModelV2 {
  notes?: Note[]
  frames?: Frame[]
  wireSegments?: WireSegment[]
}

/**
 * Canonical function of a single conductor (core) in a {@link WireRun}. `Lsw` is a switched phase,
 * `T1`/`T2` are travellers, `ctrl` a control signal, `sig` one member of a signal pair (DALI, bus)
 * and `spare` an unused core. Signal systems are described by {@link WireConductor.signal}, never
 * by extra functions.
 */
export type WireConductorFunction =
  | 'L1'
  | 'L2'
  | 'L3'
  | 'N'
  | 'PE'
  | 'Lsw'
  | 'T1'
  | 'T2'
  | 'ctrl'
  | 'sig'
  | 'spare'

/**
 * Abstract logical port of a device: which pole of which input or output. No physical device
 * clamps are modelled. `port` is a stable logical id ('out', 'in', or a domotica channel id);
 * display text like 'Q1.3' is a label, not the key.
 */
export interface DevicePortRef {
  kind: 'protection' | 'trunk_device' | 'endpoint'
  id: string
  port: string
  pole: string
}

/**
 * One conductor (core) of a wire run. Kept as a list rather than a scalar count so the endgame
 * per-conductor model (colour, per-core section, terminal identity) can grow without a reshape.
 * The default set is derived from the branch phase shape (poles-aware); a manual edit sets
 * {@link WireRun.conductorsOverridden}.
 */
export interface WireConductor {
  /**
   * Stable identity of the physical core within its run. Survives reseeding, function edits and
   * cable changes; copied when a run forks. Absent only on data written before core identity, in
   * which case it is assigned deterministically on load (see `lib/wires/conductorIdentity`).
   */
  id?: string
  function: WireConductorFunction
  /** Optional per-core section override in mm²; falls back to {@link WireRun.cable}.sectionMm2. */
  sectionMm2?: number
  /** Derived from function and cable kind when absent; an explicit value overrides. */
  colour?: string
  /**
   * Authored core colour, IEC 60757 (`BN`, `GNYE`, `WHGN` = white with a green ring). Absent means
   * derived from the cable (`lib/wires/conductorColours`); a code equal to the derived one is never stored.
   * Dropped when the cable kind or its core scheme changes. Never set on a PE core.
   */
  colourCode?: string
  /** Printed core number or marking on control cables. */
  marking?: string
  /** What this core serves when it serves one specific port: the output it switches, the traveller it is. */
  assignment?: { port?: DevicePortRef; traveller?: 'T1' | 'T2'; group?: string }
  /**
   * One core of a signal pair. Each member is its own conductor: polarity insensitive does not
   * mean the two may be joined.
   */
  signal?: { pair: string; member: 'a' | 'b'; polarity?: '+' | '-' }
}

/** One end of one core: what a junction termination attaches to. */
export interface CoreEndRef {
  wireAnchor: string
  coreId: string
  end: 'source' | 'load'
}

/**
 * Canonical per-edge wire entity (Goal 19 / ADR-0002). A run holds the shared cable spec and
 * conductor model; {@link WireRun.members} lists the relationship ids that share it, and length is
 * stored per member edge. A run is edge-borne: it is referenced from electrical path relationships
 * via `relationship.properties.wireRef` and is never projected as a graph node.
 */
export interface WireRun {
  id: string
  /**
   * Stable canonical anchor keys of the edges sharing this run (the link/unlink primitive; length
   * is per member). Anchors — not volatile relationship ids — so a run survives graph re-derivation;
   * see `deriveWireAnchorKey` in `lib/projectV2/wireRuns`. `builder.ts` computes the same key per
   * edge and stamps `relationship.properties.wireRef`. An edge whose anchor matches no run falls
   * back to a default wire rather than orphaning.
   */
  members: string[]
  /** Shared cable spec: kind / sectionMm2 / fireClass / hasPE. */
  cable: CableSpec
  /**
   * True when the fire class was explicitly set to none: `cable.fireClass` stays empty instead of
   * inheriting the upstream connection's or circuit's class. Missing = an empty class inherits.
   */
  fireClassNone?: boolean
  /**
   * True when `cable.kind` was never chosen for this AC circuit run and follows
   * `Installation.defaultCableKind`; the rest of `cable` stays authored. Missing = authored kind.
   */
  followsDefaultCable?: boolean
  /** Shared conductor model, default-derived from the branch phase shape, overridable. */
  conductors: WireConductor[]
  /** True when conductors were set manually and must survive a system/phase change unchanged. */
  conductorsOverridden?: boolean
  /**
   * Former core ids per member anchor, kept when a member joined this run from another run: the
   * member's old core id maps to the core of this run with the same function and assignment.
   * References to `(anchor, oldId)` resolve through it; cores without a unique counterpart have no
   * alias and stay orphaned.
   */
  coreAliases?: Record<string, Record<string, string>>
  /**
   * Physical medium of the run (Goal 19). `'busbar'` = a shared solid bar whose copper thickness is
   * carried in {@link WireRun.cable}.sectionMm2 and whose bars-per-phase are its conductors;
   * `'cable'` = individual conductors. Default `'cable'`. A bus is modelled as one shared busbar run
   * whose members are its tap edges; forking a tap unlinks it into its own run and flips it to
   * `'cable'`. Independent of whether the one-wire *draws* a bus rail.
   */
  medium?: 'cable' | 'busbar'
  /** Conductor material for every core of a cable or busbar. Default copper. */
  material?: 'copper' | 'aluminium'
  /**
   * For a busbar run, how each tap's length is accounted: `'from-feeder'` (star — measured back to
   * the feed point) or `'chained'` (each tap ≈ its neighbour spacing). Affects only per-member
   * `segmentLengths`, not topology; the difference is typically 30–50 cm.
   */
  busTapLengthMode?: 'from-feeder' | 'chained'
  /** `'wall'` is in-wall; `'on-wall'` is surface-mounted; `'none'` stops route inheritance. */
  route?: 'none' | 'wall' | 'on-wall' | 'ground' | 'air'
  inTube?: boolean
  /** Per-member-edge run length in metres, keyed by the same anchor keys as {@link WireRun.members}. */
  segmentLengths?: Record<string, number>
  /**
   * Provenance of {@link WireRun.segmentLengths}, keyed the same way. `'estimated'` marks a length
   * accepted from the plan-based route estimate; 'estimated-stale' requires review after a
   * calibration change and carries no numerical length. A missing entry means the user entered it.
   */
  segmentLengthSources?: Record<string, 'estimated' | 'estimated-stale'>
  labels?: {
    hideWireLabel?: boolean
    showFireClassLabel?: boolean
    showWireLengthLabel?: boolean
    /**
     * Draw IEC 60617 conductor tick marks on this run in the one-wire and structure views.
     * Applies to this run only: downstream connections have their own runs and toggle.
     */
    showConductorMarks?: boolean
    /**
     * Conductor tick marks on the horizontal branch piece of a run that also draws a vertical
     * stem (the stem and its first branch share one run). Toggled apart from the stem.
     */
    showBranchConductorMarks?: boolean
    /** Draw the cable's core colours beside its wire (once per cable, where the cable caption sits). */
    showConductorColours?: boolean
  }
}

export interface ElectricalModelV2 {
  installation: Installation
  panels: Panel[]
  devices: ElectricalDeviceV2[]
  planWiring?: PlanWiringModel
  oneWire: OneWireModelV2
  /** Optional so projects created before the supply workspace remain valid and unchanged. */
  supplyAssemblies?: OffGridSupplyAssembly[]
  auxiliaryEnclosures?: AuxiliaryElectricalEnclosure[]
  /**
   * Canonical per-edge wire runs (Goal 19 / ADR-0002). Optional during the transition: absent on
   * projects written before `2.2.0`; the `2.2.0` migration seeds it best-effort from
   * `Circuit.sectionWireOverrides`, `FeedTopology.wireSections`, and `SupplyConnection.wireProperties`
   * (unmapped legacy data falls back to a default wire rather than blocking the migration). The
   * `2.3.0` migration repairs the routes that seed lost (on-wall vs. in-wall).
   */
  wireRuns?: WireRun[]
  /**
   * Terminal strips, junction boxes and junction panels as physical assets with stable ids. One-wire
   * occurrences link to them through `junctionAssetId`. Editions without the junction editor keep
   * the collection unchanged.
   */
  junctionAssets?: JunctionAsset[]
  /** DIN rails holding terminal strips (in boards and junction panels). */
  terminalRails?: TerminalRail[]
  /** Terminal block shapes and user-built types used by this project, so it opens without a catalog. */
  terminalShapes?: TerminalShape[]
}

export interface DisciplineModelsV2 {
  electrical?: ElectricalModelV2
  telecom?: Record<string, unknown>
  sanitary?: Record<string, unknown>
  heating?: Record<string, unknown>
  hvac?: Record<string, unknown>
}

export interface ValidationStateV2 {
  lastValidatedAt?: string
  quarantinedItems?: QuarantinedItem[]
}

export type ChronologyDateGranularityV2 = 'year' | 'month' | 'day' | 'instant'

export type ChronologyEventKindV2 =
  | 'creation'
  | 'renovation'
  | 'extension'
  | 'inspection'
  | 'version'
  | 'import'
  | 'custom'

export type ChronologySourceV2 = 'manual' | 'version' | 'import' | 'reconstructed'

export type ChronologyAssignmentRoleV2 = 'added' | 'changed' | 'removed' | 'exists-at'

export interface ChronologyEntityRefV2 {
  system?: SystemKindV2
  discipline?: keyof DisciplineModelsV2 | 'custom'
  type: string
  id: string
}

export interface ChronologyEventV2 {
  id: string
  date: string
  granularity: ChronologyDateGranularityV2
  kind: ChronologyEventKindV2
  label?: string
  source: ChronologySourceV2
  versionId?: string
  savedAt?: string
  metadata?: Record<string, unknown>
}

export interface ChronologyAssignmentV2 {
  id: string
  eventId: string
  entityRef: ChronologyEntityRefV2
  role: ChronologyAssignmentRoleV2
  source: 'manual' | 'version-diff' | 'inferred' | 'import'
  locked?: boolean
  metadata?: Record<string, unknown>
  /** Optional geometry/property evidence for offline historical and demolition views. */
  snapshot?: {
    before?: ElementModelV2
    after?: ElementModelV2
  }
}

export interface ChronologyModelV2 {
  version: 1
  events: ChronologyEventV2[]
  assignments: ChronologyAssignmentV2[]
}

export type CommentCanvasKindV2 = ViewKindV2 | 'custom'

/** Reserved compatibility data preserved without interpretation. */
export type CommentModelV2 = Record<string, unknown>

export interface ProjectV2 {
  schemaVersion: ProjectV2SchemaVersion
  collaboration: ProjectCollaborationManifestV2
  project: ProjectV2Meta
  site?: SiteModelV2
  building: BuildingModelV2
  systems: SystemModelV2[]
  layers: LayerModelV2[]
  elements: ElementModelV2[]
  relationships: RelationshipModelV2[]
  views: ViewModelV2[]
  assets: AssetModelV2[]
  disciplines: DisciplineModelsV2
  comments: CommentModelV2
  chronology: ChronologyModelV2
  validation?: ValidationStateV2
}
