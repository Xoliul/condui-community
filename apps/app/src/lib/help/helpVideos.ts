/**
 * The tutorial videos help links to. Kept free of imports: the account admin page and
 * `scripts/check-help-videos.mjs` read it too.
 */
export const HELP_VIDEOS = {
  firstProject: 'weg7Dgw7scE',
  oneWire: 'Vj7Fp0D3aNQ',
  placeSymbols: 'rsRLnT66SVA',
  supply: 'GchatemdRTg',
  importPlan: 'qS-eSPPimaY',
  drawPlan: 'wH2O2RdRhSI',
  panel: 'zziYiGy-JtI',
  labels: 'z6jbImL-xy4',
  ipad: 'N6XtGLqI3W8',
  offline: 'ijO-ul0WVLw',
} as const

export type HelpVideoId = keyof typeof HELP_VIDEOS

/**
 * Words each video's own (Dutch) YouTube title must contain. This catches a link that still
 * works but points at the wrong video, which a reachability check alone would miss.
 */
export const HELP_VIDEO_EXPECTED_TITLES: Record<HelpVideoId, string> = {
  firstProject: 'Eerste Project',
  oneWire: 'Stroombaan en kringen',
  placeSymbols: 'Symbolen Plaatsen',
  supply: 'backup voeding',
  importPlan: 'Plan importeren',
  drawPlan: 'Grondplan Tekenen',
  panel: 'Verdeelbord herbedraden',
  labels: 'Kastenlabels',
  ipad: 'tekenen op iPad met',
  offline: 'offline installeren',
}

/** `public_app_settings` key: a JSON object of video name to address, set by admins. */
export const HELP_VIDEO_URLS_SETTING_KEY = 'help_video_urls'

/** The only addresses admins may set; the database enforces the same shape. */
export const HELP_VIDEO_URL_PATTERN = /^https:\/\/(?:www\.youtube\.com\/watch\?v=|youtu\.be\/)[A-Za-z0-9_-]{11}(?:[&?]\S*)?$/

export type HelpVideoOverrides = Partial<Record<HelpVideoId, string>>

/** Reads the stored setting, dropping anything unknown or malformed so help keeps its defaults. */
export function parseHelpVideoOverrides(value: string | null | undefined): HelpVideoOverrides {
  let data: unknown
  try {
    data = JSON.parse(value || '{}')
  } catch {
    return {}
  }
  if (!data || typeof data !== 'object') return {}
  return Object.fromEntries(
    Object.entries(data).filter(
      ([name, url]) => Object.hasOwn(HELP_VIDEOS, name) && typeof url === 'string' && HELP_VIDEO_URL_PATTERN.test(url),
    ),
  )
}
