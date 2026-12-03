/**
 * Finds what help should talk about for a spot in the editor. Controls opt in with
 * `data-help-topic`; the large areas are recognised from attributes they already carry.
 */
import { listCanvasParts, pickCanvasPart, type HelpBox, type HelpCanvasPart } from './helpCanvasParts'
import type { HelpTopicId } from './helpTopics'

/** Marks help's own surfaces, which picking must look through. */
export const HELP_UI_ATTRIBUTE = 'data-help-ui'
/** On a button that opens a closed menu: picking lets the click through, so its rows can be picked. */
export const HELP_OPENS_ATTRIBUTE = 'data-help-opens'

const CANVAS_TOPICS: Record<string, HelpTopicId> = {
  eendraad: 'oneWire',
  plan: 'plan',
  panel: 'panel',
  documents: 'documents',
}

const DOCK_TOPICS: Record<string, HelpTopicId> = {
  library: 'library',
  tally: 'tally',
  validation: 'validation',
  comments: 'comments',
  quickPlacer: 'quickPlacer',
}

/** Controls recognised by a test id they already have. */
const TEST_ID_TOPICS: Record<string, HelpTopicId> = {
  'app-menu-export': 'exportPdf',
  'app-menu-import': 'importFiles',
  'local-project-badge': 'storage',
}

const TEST_ID_SELECTOR = Object.keys(TEST_ID_TOPICS).map((id) => `[data-testid="${id}"]`).join(', ')

/** Everything that can be picked. Nested matches resolve to the innermost one. */
export const HELP_TARGET_SELECTOR =
  `[data-help-topic], [data-dock-panel], [data-viewport-canvas], [data-properties-panel], ${TEST_ID_SELECTOR}`

/** The large areas picking mode outlines; single controls light up on hover only. */
export const HELP_AREA_SELECTOR = 'header[data-help-topic], [data-dock-panel], [data-viewport-canvas], [data-properties-panel]'

export interface HelpTarget {
  topicId: HelpTopicId
  element: Element
}

function topicOf(element: Element): HelpTopicId | null {
  const explicit = element.getAttribute('data-help-topic')
  if (explicit) return explicit as HelpTopicId
  const testId = element.getAttribute('data-testid')
  if (testId && TEST_ID_TOPICS[testId]) return TEST_ID_TOPICS[testId]
  const dock = element.getAttribute('data-dock-panel')
  if (dock != null) return DOCK_TOPICS[dock] ?? null
  const canvas = element.getAttribute('data-viewport-canvas')
  if (canvas != null) return CANVAS_TOPICS[canvas] ?? null
  return element.hasAttribute('data-properties-panel') ? 'properties' : null
}

export function helpTargetForElement(element: Element | null): HelpTarget | null {
  let current = element?.closest(HELP_TARGET_SELECTOR) ?? null
  while (current) {
    const topicId = topicOf(current)
    if (topicId) return { topicId, element: current }
    current = current.parentElement?.closest(HELP_TARGET_SELECTOR) ?? null
  }
  return null
}

/**
 * The control's own name, so help can call it what the screen calls it. Sections
 * (`data-help-named="child"`) are named by their header button.
 */
function labelOf(element: Element): string | undefined {
  const explicit = element.getAttribute('data-help-label')
  if (explicit) return explicit
  const named = element.getAttribute('data-help-named')
  if (named == null) return undefined
  const source = named === 'child' ? element.querySelector(':scope > button') : element
  const text = source?.getAttribute('aria-label') || source?.textContent || source?.getAttribute('title')
  return text?.trim().replace(/\s+/g, ' ').slice(0, 60) || undefined
}

export interface HelpHit {
  topicId: HelpTopicId
  box: HelpBox
  /** What the screen calls the picked control. */
  label?: string
  /** Catalogue symbol the hit is about, for its name and reference page. */
  symbolId?: string
  /** Validation rule of the picked warning or error. */
  ruleId?: string
  /** Project element under the pointer in a diagram. */
  elementId?: string
}

export const helpBoxOf = (element: Element): HelpBox => {
  const { left, top, width, height } = element.getBoundingClientRect()
  return { left, top, width, height }
}

export function helpHitForElement(element: Element | null): HelpHit | null {
  const target = helpTargetForElement(element)
  if (!target) return null
  const label = labelOf(target.element)
  const symbolId = target.element.getAttribute('data-help-symbol')
  const ruleId = target.topicId === 'validationIssue' ? target.element.getAttribute('data-validation-rule') : null
  return {
    topicId: target.topicId,
    box: helpBoxOf(target.element),
    ...(label ? { label } : {}),
    ...(symbolId ? { symbolId } : {}),
    ...(ruleId ? { ruleId } : {}),
  }
}

/** Looks up the diagram parts once and remembers them, for a view that cannot move meanwhile. */
export function createCanvasPartCache(): (canvas: Element) => HelpCanvasPart[] {
  const cache = new Map<Element, HelpCanvasPart[]>()
  return (canvas) => {
    const parts = cache.get(canvas) ?? listCanvasParts(canvas)
    cache.set(canvas, parts)
    return parts
  }
}

/**
 * The topmost pickable thing under a point, ignoring help's own overlay and panel. Over
 * the one-wire diagram that is the part under the pointer, when there is one.
 */
export function helpTargetAtPoint(
  doc: Document,
  x: number,
  y: number,
  partsOf: (canvas: Element) => HelpCanvasPart[] = listCanvasParts,
): HelpHit | null {
  if (typeof doc.elementsFromPoint !== 'function') return null
  const element = doc.elementsFromPoint(x, y).find((candidate) => !candidate.closest(`[${HELP_UI_ATTRIBUTE}]`))
  const area = helpTargetForElement(element ?? null)
  if (!area) return null
  const part = area.topicId === 'oneWire' && area.element.hasAttribute('data-viewport-canvas')
    ? pickCanvasPart(partsOf(area.element), x, y)
    : null
  return part ?? helpHitForElement(element ?? null)
}

export function listHelpAreas(doc: Document): HelpBox[] {
  return [...doc.querySelectorAll(HELP_AREA_SELECTOR)].flatMap((element) => {
    const box = helpBoxOf(element)
    return box.width > 0 && box.height > 0 ? [box] : []
  })
}
