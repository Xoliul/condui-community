/**
 * The in-app help catalogue: which guides, video and AREI pages belong to each part of the
 * editor or task. Every help surface reads from here.
 */

/** Docs pages, as site routes. Each must exist in every docs language (see the test). */
import { parseYoutubeVideoId } from '@/lib/youtube/parseYoutubeVideoId'
import { HELP_VIDEOS, type HelpVideoId, type HelpVideoOverrides } from './helpVideos'

export const HELP_DOC_PATHS = {
  library: 'panels/library',
  placeSymbols: 'workflows/place-move-symbols',
  quickPlacer: 'panels/quick-placer',
  oneWire: 'panels/one-wire-canvas',
  firstOneWire: 'workflows/first-one-wire',
  advancedOneWire: 'workflows/advanced-one-wire',
  autoLabel: 'panels/one-wire-canvas/auto-label',
  installDates: 'panels/one-wire-canvas/install-dates',
  supplyFrame: 'panels/one-wire-canvas/supply-frame',
  backupSupplies: 'workflows/backup-off-grid-supplies',
  plan: 'panels/plan-canvas',
  importPlan: 'workflows/import-floor-plan',
  drawPlan: 'workflows/drawing-floor-plan',
  drawMode: 'panels/plan-canvas/draw-mode',
  floors: 'workflows/manage-floors',
  panel: 'panels/panel-canvas',
  rewireCabinet: 'workflows/rewire-cabinet',
  labelStrips: 'label-strips',
  documents: 'panels/documents-canvas',
  properties: 'panels/properties',
  validation: 'validation',
  tally: 'hardware-tally',
  comments: 'project-management/comments',
  pdfExport: 'pdf-export',
  versions: 'project-management/versions',
  shortcuts: 'editor/settings-shortcuts',
  labelMode: 'panels/panel-canvas/label-mode',
  sharing: 'project-management/sharing-qr-labels',
  storage: 'project-management/local-cloud',
  importFiles: 'project-management/import-formats',
  createProject: 'workflows/create-project',
  domotica: 'workflows/domotica',
} as const

export type HelpDocId = keyof typeof HELP_DOC_PATHS

/** AREI companion-site pages. */
export const HELP_AREI_PATHS = {
  symbols: 'symbols',
  protection: 'terms/protection-devices',
  shortCircuit: 'terms/short-circuit',
  selectivity: 'terms/selectivity',
  wiring: 'terms/wiring',
  supply: 'issues/special-environments',
  issues: 'issues',
} as const

export type HelpAreiId = keyof typeof HELP_AREI_PATHS

export { HELP_VIDEOS, type HelpVideoId }

export const HELP_VIDEO_CHANNEL_URL = 'https://www.youtube.com/@condui_app'

export interface HelpVideo {
  id: HelpVideoId
  url: string
  youtubeId: string | null
  /** Bundled artwork (`apps/marketing/docs/youtube-thumbnails`). */
  thumbnail: string | null
}

/** Languages with their own artwork; every other language shows English. */
export const HELP_THUMBNAIL_LANGUAGES = ['en', 'nl', 'fr', 'de'] as const

const bundledThumbnail = (youtubeId: string, language: string) => {
  const base = language.slice(0, 2).toLowerCase()
  const folder = (HELP_THUMBNAIL_LANGUAGES as readonly string[]).includes(base) ? base : 'en'
  return `/help/thumbnails/${folder}/${youtubeId}.jpg`
}

/**
 * The video to show. A configured address replaces the default one; when it is not one of
 * the known videos, its YouTube thumbnail and the default title are used.
 */
export function resolveHelpVideo(
  id: HelpVideoId | undefined,
  language: string,
  overrideUrl?: string,
  overrides: HelpVideoOverrides = {},
): HelpVideo | null {
  if (!id) return null
  if (overrideUrl) {
    const youtubeId = parseYoutubeVideoId(overrideUrl)
    const known = (Object.keys(HELP_VIDEOS) as HelpVideoId[]).find((key) => HELP_VIDEOS[key] === youtubeId)
    return { id: known ?? id, url: overrideUrl, youtubeId, thumbnail: known && youtubeId ? bundledThumbnail(youtubeId, language) : null }
  }
  const shipped = HELP_VIDEOS[id]
  // An admin's replacement is the same video re-published, so it keeps this slot's artwork.
  const url = overrides[id] ?? `https://www.youtube.com/watch?v=${shipped}`
  return { id, url, youtubeId: parseYoutubeVideoId(url), thumbnail: bundledThumbnail(shipped, language) }
}

export interface HelpTopic {
  docs: readonly HelpDocId[]
  video?: HelpVideoId
  arei?: readonly HelpAreiId[]
}

export const HELP_TOPICS = {
  // Parts of the editor
  menu: { docs: ['pdfExport', 'versions', 'shortcuts'] },
  library: { docs: ['library', 'placeSymbols', 'quickPlacer'], video: 'placeSymbols', arei: ['symbols'] },
  properties: { docs: ['properties'] },
  oneWire: { docs: ['firstOneWire', 'oneWire', 'advancedOneWire', 'autoLabel'], video: 'oneWire', arei: ['wiring', 'protection'] },
  plan: { docs: ['plan', 'importPlan', 'drawMode', 'floors'], video: 'placeSymbols' },
  panel: { docs: ['panel', 'rewireCabinet', 'labelStrips'], video: 'panel' },
  documents: { docs: ['documents'] },
  validation: { docs: ['validation'], arei: ['issues'] },
  validationIssue: { docs: ['validation'] },
  tally: { docs: ['tally'] },
  comments: { docs: ['comments'] },
  quickPlacer: { docs: ['quickPlacer', 'placeSymbols'], video: 'placeSymbols' },
  // Parts of the one-wire diagram
  supplyAssembly: { docs: ['supplyFrame', 'backupSupplies'], video: 'supply', arei: ['supply'] },
  supplyDevice: { docs: ['supplyFrame', 'backupSupplies', 'placeSymbols'], video: 'supply', arei: ['supply', 'symbols'] },
  board: { docs: ['firstOneWire', 'advancedOneWire', 'autoLabel'], video: 'oneWire', arei: ['protection', 'selectivity'] },
  protection: { docs: ['firstOneWire', 'oneWire', 'validation'], video: 'oneWire', arei: ['protection', 'shortCircuit', 'selectivity'] },
  point: { docs: ['placeSymbols', 'autoLabel', 'quickPlacer'], video: 'placeSymbols', arei: ['symbols'] },
  wireDevice: { docs: ['advancedOneWire', 'oneWire'], video: 'oneWire', arei: ['symbols', 'wiring'] },
  // Single controls and panel sections
  librarySymbol: { docs: ['placeSymbols', 'library'], video: 'placeSymbols', arei: ['symbols'] },
  versions: { docs: ['versions'] },
  sharing: { docs: ['sharing'] },
  storage: { docs: ['storage'] },
  importFiles: { docs: ['importFiles'] },
  settings: { docs: ['shortcuts'] },
  undo: { docs: ['shortcuts', 'versions'] },
  canvases: { docs: ['oneWire', 'plan', 'panel'] },
  planWiring: { docs: ['plan', 'placeSymbols'] },
  planImage: { docs: ['importPlan', 'plan'], video: 'importPlan' },
  floors: { docs: ['floors'], video: 'drawPlan' },
  labelMode: { docs: ['labelMode', 'labelStrips'], video: 'labels' },
  panelArrange: { docs: ['panel', 'rewireCabinet'], video: 'panel' },
  rewire: { docs: ['rewireCabinet', 'panel'], video: 'panel' },
  installDates: { docs: ['installDates', 'oneWire'] },
  naming: { docs: ['autoLabel'] },
  domotica: { docs: ['domotica', 'placeSymbols'], arei: ['symbols'] },
  projectDetails: { docs: ['createProject', 'properties'] },
  installationDetails: { docs: ['createProject', 'validation'], arei: ['supply', 'protection', 'shortCircuit'] },
  cables: { docs: ['properties', 'validation'], arei: ['wiring', 'shortCircuit'] },
  wallProperties: { docs: ['drawMode', 'drawPlan'], video: 'drawPlan' },
  // Other tasks
  importPlan: { docs: ['importPlan', 'plan'], video: 'importPlan' },
  drawPlan: { docs: ['drawPlan', 'drawMode', 'floors'], video: 'drawPlan' },
  labels: { docs: ['labelStrips', 'autoLabel'], video: 'labels' },
  exportPdf: { docs: ['pdfExport'] },
} as const satisfies Record<string, HelpTopic>

export type HelpTopicId = keyof typeof HELP_TOPICS

/** The page help opens on, and the welcome on a first visit. */
export const HELP_START: { video: HelpVideoId; docs: readonly HelpDocId[] } = {
  video: 'firstProject',
  docs: ['createProject', 'firstOneWire', 'importPlan'],
}

export const getHelpTopic = (id: HelpTopicId): HelpTopic => HELP_TOPICS[id]
