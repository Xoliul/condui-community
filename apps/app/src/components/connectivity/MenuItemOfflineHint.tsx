import { useTranslation } from 'react-i18next'
import { WifiOff } from 'lucide-react'
import {
  OFFLINE_HINT_BADGE_CLASS,
  OFFLINE_HINT_BADGE_ICON_MENU,
  OFFLINE_HINT_BADGE_SIZE_MENU,
} from '@/lib/connectivity/offlineIconStyles'

/** Small round amber offline badge for disabled menu rows (burger menu, etc.). */
export function MenuItemOfflineHint({ className = '' }: { className?: string }) {
  const { t } = useTranslation()
  return (
    <span
      className={`${OFFLINE_HINT_BADGE_CLASS} ${OFFLINE_HINT_BADGE_SIZE_MENU} ${className}`.trim()}
      aria-hidden
      title={t('connectivity.offlineIndicatorTitle')}
    >
      <WifiOff className={OFFLINE_HINT_BADGE_ICON_MENU} />
    </span>
  )
}
