import { SymbolPreview } from '@/components/library/SymbolItem'
import { getSymbolById } from '@/lib/symbols'
import type { PanelFeedOrganization } from '@/lib/panel/panelFeedOrganization'

interface FeedOrganizationOption {
  value: PanelFeedOrganization
  label: string
  disabled: boolean
}

/** Feed choice led by the one-wire feed symbols: one for a single feed, two for a split. */
export function FeedOrganizationPicker({
  options,
  value,
  onSelect,
}: {
  options: FeedOrganizationOption[]
  value: PanelFeedOrganization
  onSelect: (value: PanelFeedOrganization) => void
}) {
  return (
    <div className="grid grid-cols-2 gap-2">
      {options.map((option) => {
        const active = value === option.value
        const symbolIds = option.value === 'single' ? ['mains'] : ['mains', 'backup_feed']
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={active}
            disabled={option.disabled}
            onClick={() => onSelect(option.value)}
            className={`flex min-w-0 flex-col items-center gap-1 break-words rounded-md border px-2 py-2 text-center text-sm font-medium ${
              active
                ? 'border-sky-500 bg-sky-50 text-sky-700 dark:bg-sky-900/30 dark:text-sky-300'
                : 'border-gray-300 bg-white text-gray-700 hover:border-sky-300 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300'
            } ${option.disabled ? 'cursor-not-allowed opacity-50' : ''}`}
          >
            <span aria-hidden="true" className="flex justify-center gap-1 [&>div]:h-12 [&>div]:w-12">
              {symbolIds.map((id) => (
                <SymbolPreview key={id} svgPath={getSymbolById(id)?.svgPath ?? ''} symbolId={id} />
              ))}
            </span>
            {option.label}
          </button>
        )
      })}
    </div>
  )
}
