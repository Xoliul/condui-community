import { trackGoogleAnalyticsEvent } from '@/lib/analytics/googleAnalytics'
import type { HelpHit } from '@/lib/help/helpTargets'
import { closedHelpState, useHelpStore, type HelpSubject } from '@/stores/helpStore'
import { useUIStore } from '@/stores/uiStore'
import { describeHelpHit, type DescribedHelpHit } from './describeHelpHit'

export type HelpEntrySource = 'button' | 'menu' | 'palette'

/** First visit: the start page as a welcome, in place of the old tutorial card. */
export function openWelcomeHelp(): void {
  track('help_open', { entry_source: 'welcome' })
  useHelpStore.setState({ ...closedHelpState, view: 'home', welcome: true, openedAt: Date.now() })
}
export type HelpResourceKind = 'video' | 'guide' | 'arei' | 'docs_home' | 'video_channel' | 'support'

/** Several canvases are usually open, so help events record all of them. */
function editorContext(): Record<string, string> {
  const { viewportLayout } = useUIStore.getState()
  return { canvases_open: viewportLayout.panels.map((panel) => panel.canvas).sort().join('+') }
}

function track(event: string, params: Record<string, string | number | boolean> = {}): void {
  trackGoogleAnalyticsEvent(event, { ...editorContext(), ...params })
}

export function openHelp(entrySource: HelpEntrySource): void {
  track('help_open', { entry_source: entrySource })
  useHelpStore.setState({ ...closedHelpState, view: 'home', openedAt: Date.now() })
}

const subjectOf = ({ label, symbolId, ruleId, fromProperties }: DescribedHelpHit): HelpSubject => ({
  ...(label ? { label } : {}),
  ...(symbolId ? { symbolId } : {}),
  ...(ruleId ? { ruleId } : {}),
  ...(fromProperties ? { fromProperties } : {}),
})

const pickParams = (hit: DescribedHelpHit) => ({
  surface: hit.topicId,
  ...(hit.symbolId ? { symbol_id: hit.symbolId } : {}),
  ...(hit.ruleId ? { rule_id: hit.ruleId } : {}),
})

/** "Help with …" from a right-click: opens straight on what was clicked. */
export function openHelpForHit(raw: HelpHit): void {
  const hit = describeHelpHit(raw)
  track('help_open', { entry_source: 'context_menu', ...pickParams(hit) })
  useHelpStore.setState({
    ...closedHelpState, view: 'topic', topicId: hit.topicId, subject: subjectOf(hit), position: useHelpStore.getState().position, openedAt: Date.now(),
  })
}

/** The panel stays where it was; only what it shows changes. */
export function pickHelpHit(raw: HelpHit): void {
  const hit = describeHelpHit(raw)
  track('help_pick', pickParams(hit))
  useHelpStore.setState({ view: 'topic', topicId: hit.topicId, subject: subjectOf(hit) })
}

/** Reads the live store, which can be ahead of the value a component last rendered. */
export const isHelpClosed = (): boolean => useHelpStore.getState().view === 'closed'

export function closeHelp(): void {
  const { view, openedAt, openedResource } = useHelpStore.getState()
  if (view === 'closed') return
  track('help_close', {
    opened_resource: openedResource,
    seconds_open: openedAt == null ? 0 : Math.round((Date.now() - openedAt) / 1000),
  })
  useHelpStore.setState(closedHelpState)
}

export function toggleHelp(entrySource: HelpEntrySource): void {
  if (useHelpStore.getState().view === 'closed') openHelp(entrySource)
  else closeHelp()
}

export function startHelpPicking(): void {
  track('help_pick_start')
  useHelpStore.setState({ view: 'picking' })
}

export function cancelHelpPicking(): void {
  track('help_pick', { outcome: 'cancelled' })
  useHelpStore.setState({ view: 'home', topicId: null })
}

export function showHelpHome(): void {
  useHelpStore.setState({ view: 'home', topicId: null })
}

export function moveHelpPanel(position: { x: number; y: number }): void {
  useHelpStore.setState({ position })
}

export function recordHelpResourceOpen(kind: HelpResourceKind, resource: string): void {
  const { topicId } = useHelpStore.getState()
  track('help_resource_open', { surface: topicId ?? 'home', kind, resource })
  useHelpStore.setState({ openedResource: true })
}
