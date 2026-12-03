import { CircleHelp, ExternalLink, Scale } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { MenuItemOfflineHint } from '@/components/connectivity/MenuItemOfflineHint'
import { EditorResourceLink } from '@/components/menu/EditorResourceLink'
import { openHelp } from '@/handlers/help/helpActions'
import { useOnlineStatus } from '@/hooks/useOnlineStatus'
import { trackGoogleAnalyticsEvent } from '@/lib/analytics/googleAnalytics'
import { getCompanionSiteUrl } from '@/utils/mainAppUrl'

interface HelpMenuItemsProps {
  onClose: () => void
  className: string
  disabledClassName: string
  iconClassName: string
}

/** Help and AREI entries of the main menu, shared by both editions. Guides and videos live in Help. */
export function HelpMenuItems({ onClose, className, disabledClassName, iconClassName }: HelpMenuItemsProps) {
  const { t, i18n } = useTranslation()
  const { isOffline } = useOnlineStatus()
  const areiUrl = getCompanionSiteUrl('arei', i18n.language)
  return (
    <>
      <button
        type="button"
        role="menuitem"
        data-testid="app-menu-help"
        onClick={() => {
          onClose()
          openHelp('menu')
        }}
        className={className}
      >
        <CircleHelp className={iconClassName} aria-hidden />
        <span className="min-w-0 flex-1">{t('help.button')}</span>
      </button>
      <EditorResourceLink
        href={areiUrl}
        disabled={isOffline}
        disabledTitle={t('connectivity.offlineIndicatorTitle')}
        className={className}
        disabledClassName={disabledClassName}
        onClick={() => {
          onClose()
          trackGoogleAnalyticsEvent('app_resource_open', { resource: 'arei' })
        }}
      >
        <Scale className={iconClassName} aria-hidden />
        <span className="min-w-0 flex-1">{t('menu.areiGuide')}</span>
        {isOffline ? <MenuItemOfflineHint /> : <ExternalLink className="h-3.5 w-3.5" aria-hidden />}
      </EditorResourceLink>
    </>
  )
}
