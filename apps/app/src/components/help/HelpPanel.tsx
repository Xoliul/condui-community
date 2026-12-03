import { useRef, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react'
import { BookOpen, ChevronLeft, ExternalLink, GripVertical, LifeBuoy, MousePointerClick, Play, SquarePlay, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  closeHelp,
  moveHelpPanel,
  recordHelpResourceOpen,
  showHelpHome,
  startHelpPicking,
  type HelpResourceKind,
} from '@/handlers/help/helpActions'
import { useInstallationCountry } from '@/hooks/useInstallationCountry'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import {
  getHelpTopic,
  HELP_AREI_PATHS,
  HELP_DOC_PATHS,
  HELP_START,
  HELP_VIDEO_CHANNEL_URL,
  resolveHelpVideo,
  type HelpDocId,
  type HelpTopicId,
  type HelpVideo,
} from '@/lib/help/helpTopics'
import { HELP_UI_ATTRIBUTE } from '@/lib/help/helpTargets'
import type { HelpVideoOverrides } from '@/lib/help/helpVideos'
import { normalizeAddressCountry } from '@/lib/properties/addressCountry'
import { getLocalizedSymbolName } from '@/lib/symbolNames'
import { getSymbolReferenceDescription, getSymbolReferenceUrl } from '@/lib/symbolReference'
import { getSymbolById } from '@/lib/symbols'
import { getValidationAreiUrl } from '@/lib/validation/areiLinks'
import { youtubeThumbnailCandidates } from '@/lib/youtube/parseYoutubeVideoId'
import { useHelpStore } from '@/stores/helpStore'
import { getCompanionSiteUrl } from '@/utils/mainAppUrl'
import { HELP_PANEL_WIDTH } from './helpPanelPosition'

export interface HelpPanelProps {
  position: { x: number; y: number }
  /** Introduction video chosen for this deployment and device; defaults to "first project". */
  introVideoUrl?: string
  /** Addresses admins set to replace shipped videos. */
  videoUrls?: HelpVideoOverrides
  /** Hosted editor only. */
  onContactSupport?: () => void
}

const rowClass =
  'flex min-h-10 w-full shrink-0 items-center gap-2 rounded-md bg-gray-100 px-3 py-2 text-left text-sm text-gray-900 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-100 dark:hover:bg-gray-700'
const footerClass =
  'disabled:cursor-not-allowed disabled:opacity-40 flex min-w-0 flex-1 flex-col items-center gap-1 rounded-md px-1 py-2 text-center text-xs font-medium text-gray-700 hover:bg-gray-100 dark:text-gray-200 dark:hover:bg-gray-800'

function ResourceLink({ href, kind, resource, badge, children }: {
  href: string
  kind: HelpResourceKind
  resource: string
  badge?: string
  children: ReactNode
}) {
  return (
    <a className={rowClass} href={href} target="_blank" rel="noopener noreferrer"
      onClick={() => recordHelpResourceOpen(kind, resource)}>
      {badge ? (
        <span className="rounded bg-gray-300 px-1.5 py-0.5 text-[11px] font-bold dark:bg-gray-600">{badge}</span>
      ) : null}
      <span className="min-w-0 flex-1">{children}</span>
      <ExternalLink className="h-3.5 w-3.5 shrink-0 text-gray-400" aria-hidden />
    </a>
  )
}

/** The thumbnail carries the headline; the title underneath says it in the user's language. */
function VideoCard({ video }: { video: HelpVideo }) {
  const { t } = useTranslation()
  const title = t(`help.videos.${video.id}`)
  const thumbnail = video.thumbnail ?? (video.youtubeId ? youtubeThumbnailCandidates(video.youtubeId)[0] : null)
  return (
    <a href={video.url} target="_blank" rel="noopener noreferrer" aria-label={`${t('help.watchVideo')}: ${title}`}
      onClick={() => recordHelpResourceOpen('video', video.id)}
      className="group block shrink-0 overflow-hidden rounded-md border border-gray-200 bg-gray-100 hover:border-sky-500 dark:border-gray-700 dark:bg-gray-800">
      <span className="relative block aspect-video w-full bg-[#1a2638]">
        {thumbnail ? (
          <img src={thumbnail} alt="" referrerPolicy="no-referrer" className="h-full w-full object-cover" />
        ) : null}
        {/* Centred and shown on hover or keyboard focus; touch screens have no hover, so it stays visible there. */}
        <span className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 [@media(hover:none)]:opacity-100">
          <span className="flex h-16 w-16 items-center justify-center rounded-full bg-white/95 text-red-600 shadow-lg">
            <Play className="ml-1 h-8 w-8 fill-current" aria-hidden />
          </span>
        </span>
      </span>
      <span className="block px-3 py-2 text-sm font-semibold text-gray-900 dark:text-white">{title}</span>
    </a>
  )
}

export function HelpPanel({ position, introVideoUrl, videoUrls, onContactSupport }: HelpPanelProps) {
  const { t, i18n } = useTranslation()
  const view = useHelpStore((state) => state.view)
  const welcome = useHelpStore((state) => state.welcome)
  const topicId = useHelpStore((state) => state.topicId)
  const subject = useHelpStore((state) => state.subject)
  const { isOffline } = useOnlineStatus()
  const offlineTitle = isOffline ? t('connectivity.offlineIndicatorTitle') : undefined
  const installationCountry = useInstallationCountry()
  const belgian = Boolean(installationCountry && normalizeAddressCountry(installationCountry) === 'BE')
  const drag = useRef<{ pointerId: number; dx: number; dy: number } | null>(null)

  const topic = view === 'topic' && topicId ? getHelpTopic(topicId) : null
  const symbol = subject?.symbolId ? getSymbolById(subject.symbolId) : undefined
  const symbolName = symbol ? getLocalizedSymbolName(symbol, i18n.language) : undefined
  const subjectName = subject?.label ?? symbolName
  const topicTitle = (id: HelpTopicId) => t(`help.topics.${id}`)
  const heading = () => {
    if (!topic || !topicId) return welcome ? t('help.welcome') : t('help.title')
    if (!subjectName) return topicTitle(topicId)
    return subject?.fromProperties ? t('help.propertiesOf', { name: subjectName }) : subjectName
  }
  // The symbol's own reference page: more precise than any topic-wide link.
  const symbolReference = topic && symbol && getSymbolReferenceDescription(symbol.id, i18n.language) ? symbol.id : null
  const docsUrl = getCompanionSiteUrl('docs', i18n.language)
  const areiUrl = getCompanionSiteUrl('arei', i18n.language)
  const video = topic ? resolveHelpVideo(topic.video, i18n.language, undefined, videoUrls) : resolveHelpVideo(HELP_START.video, i18n.language, introVideoUrl, videoUrls)
  const docs: readonly HelpDocId[] = topic ? topic.docs : HELP_START.docs

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    drag.current = { pointerId: event.pointerId, dx: event.clientX - position.x, dy: event.clientY - position.y }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const moveDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = drag.current
    if (!current || current.pointerId !== event.pointerId) return
    moveHelpPanel({
      x: Math.min(window.innerWidth - 80, Math.max(80 - HELP_PANEL_WIDTH, event.clientX - current.dx)),
      y: Math.min(window.innerHeight - 48, Math.max(0, event.clientY - current.dy)),
    })
  }
  const endDrag = () => { drag.current = null }

  return (
    <div
      {...{ [HELP_UI_ATTRIBUTE]: '' }}
      role="complementary"
      aria-label={t('help.button')}
      data-testid={welcome ? 'e2e-tutorial-card' : 'editor-help-panel'}
      className="fixed z-[240] flex flex-col overflow-hidden rounded-md border border-gray-200 bg-white shadow-2xl dark:border-gray-600 dark:bg-gray-900"
      style={{
        left: position.x,
        top: position.y,
        width: `min(${HELP_PANEL_WIDTH}px, calc(100vw - 16px))`,
        maxHeight: `calc(100dvh - ${position.y}px - 8px)`,
      }}
    >
      <div className="flex shrink-0 items-center gap-1 border-b border-gray-200 py-2 pl-2 pr-2 dark:border-gray-700">
        {view === 'topic' ? (
          <button type="button" onClick={showHelpHome} aria-label={t('help.back')} title={t('help.back')}
            className="rounded-md p-1.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">
            <ChevronLeft className="h-5 w-5" aria-hidden />
          </button>
        ) : null}
        <div onPointerDown={startDrag} onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}
          className="flex min-h-8 min-w-0 flex-1 cursor-move touch-none select-none items-center gap-2">
          <GripVertical className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          <h2 className="min-w-0 text-base font-semibold text-gray-900 dark:text-white">{heading()}</h2>
        </div>
        <button type="button" onClick={closeHelp} aria-label={t('common.close')} title={t('common.close')}
          data-testid={welcome ? 'e2e-tutorial-close' : undefined}
          className="rounded-md p-1.5 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-gray-800">
          <X className="h-5 w-5" aria-hidden />
        </button>
      </div>

      <div data-app-scroll="true" className="flex min-h-0 flex-col gap-2 overflow-y-auto p-3">
        <button type="button" onClick={startHelpPicking} data-testid="editor-help-pick"
          className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-md bg-sky-600 px-3 text-sm font-semibold text-white hover:bg-sky-700">
          <MousePointerClick className="h-5 w-5" aria-hidden />
          {topic ? t('help.pickAgain') : t('help.pick')}
        </button>

        {video ? <VideoCard video={video} /> : null}
        {topic && belgian && subject?.ruleId ? (
          <ResourceLink href={getValidationAreiUrl(subject.ruleId, i18n.language)} kind="arei" resource={subject.ruleId} badge="AREI">
            {t('help.aboutRule')}
          </ResourceLink>
        ) : null}
        {belgian && symbolReference ? (
          <ResourceLink href={getSymbolReferenceUrl(symbolReference, i18n.language)} kind="arei" resource={symbolReference} badge="AREI">
            {t('help.aboutSymbol', { name: symbolName })}
          </ResourceLink>
        ) : null}
        {docs.map((id) => (
          <ResourceLink key={id} href={`${docsUrl}${HELP_DOC_PATHS[id]}`} kind="guide" resource={id}>
            {t(`help.docs.${id}`)}
          </ResourceLink>
        ))}
        {topic && belgian && topic.arei ? (
          <>
            <h3 className="mt-1 text-xs font-medium text-gray-500 dark:text-gray-400">{t('help.rules')}</h3>
            {topic.arei.map((id) => (
              <ResourceLink key={id} href={`${areiUrl}${HELP_AREI_PATHS[id]}`} kind="arei" resource={id} badge="AREI">
                {t(`help.arei.${id}`)}
              </ResourceLink>
            ))}
          </>
        ) : null}
      </div>

      <div className="flex shrink-0 items-stretch gap-1 border-t border-gray-200 p-1.5 dark:border-gray-700">
        {([
          { kind: 'docs_home', href: docsUrl, label: t('help.documentation'), Icon: BookOpen },
          { kind: 'video_channel', href: HELP_VIDEO_CHANNEL_URL, label: t('help.videoTutorials'), Icon: SquarePlay },
        ] as const).map(({ kind, href, label, Icon }) =>
          isOffline ? (
            <button key={kind} type="button" disabled title={offlineTitle} className={footerClass}>
              <Icon className="h-5 w-5" aria-hidden />
              {label}
            </button>
          ) : (
            <a key={kind} href={href} target="_blank" rel="noopener noreferrer" className={footerClass}
              onClick={() => recordHelpResourceOpen(kind, 'home')}>
              <Icon className="h-5 w-5" aria-hidden />
              {label}
            </a>
          ),
        )}
        {onContactSupport ? (
          <button type="button" disabled={isOffline} title={offlineTitle} className={footerClass}
            onClick={() => {
              recordHelpResourceOpen('support', topicId ?? 'home')
              closeHelp()
              onContactSupport()
            }}>
            <LifeBuoy className="h-5 w-5" aria-hidden />
            {t('help.contactSupport')}
          </button>
        ) : null}
      </div>
    </div>
  )
}
