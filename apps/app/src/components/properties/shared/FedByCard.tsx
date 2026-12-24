import { Crosshair } from 'lucide-react'
import { useTranslation } from 'react-i18next'

import { SymbolPreview } from '@/components/library/SymbolItem'
import { getSymbolById } from '@/lib/symbols'

/** What feeds a board's busbar, led by the one-wire feed symbol. The choice is made on the rail. */
export function FedByCard({
  kind,
  switched,
  detail,
  onShowSupply,
}: {
  kind: 'grid' | 'backup'
  switched: boolean
  /** Busbar name and phases, when known. */
  detail: string
  /** Absent when the supply is drawn inside its board, so there is no frame to go to. */
  onShowSupply?: (() => void) | undefined
}) {
  const { t } = useTranslation()
  const symbolId = kind === 'backup' ? 'backup_feed' : 'mains'
  const label =
    kind === 'grid'
      ? t('feedOrganization.gridFeed', 'Grid feed')
      : switched
        ? t('feedOrganization.switchableBackupMarker', 'Backup/Grid')
        : t('feedOrganization.backupFeed', 'Backup feed')

  return (
    <div className="space-y-2 rounded-md border border-gray-300 p-3 dark:border-gray-600">
      <div className="flex flex-col items-center gap-1 text-center">
        <span aria-hidden="true" className="[&>div]:h-20 [&>div]:w-20">
          <SymbolPreview svgPath={getSymbolById(symbolId)?.svgPath ?? ''} symbolId={symbolId} />
        </span>
        <span className="text-base font-medium text-gray-800 dark:text-gray-200">{label}</span>
        {detail && <span className="text-xs text-gray-600 dark:text-gray-400">{detail}</span>}
      </div>
      {onShowSupply && (
        <button
          type="button"
          data-testid="fed-by-supply"
          onClick={onShowSupply}
          className="flex w-full items-center gap-2 rounded-md border border-gray-300 px-3 py-2 text-left text-sm text-gray-800 hover:border-sky-400 dark:border-gray-600 dark:text-gray-200"
        >
          <span className="min-w-0 flex-1 truncate">{t('canvas.supplyFrame.title', 'Supply')}</span>
          <Crosshair aria-hidden className="h-3.5 w-3.5 shrink-0 text-gray-500" />
        </button>
      )}
    </div>
  )
}
