import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { X } from 'lucide-react'
import { addressKey, normalizeGroups } from '@/lib/controlLink/controlAddress'

/** The groups or functions of one connection as tags, with a field that adds more. */
export function ControlGroupChips({
  groups,
  label,
  parse,
  onChange,
}: {
  groups: string[]
  label: string
  /** Splits typed text into groups, per the system's syntax. */
  parse: (text: string) => string[]
  onChange: (groups: string[]) => void
}) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState('')
  const commit = () => {
    const next = normalizeGroups([...groups, ...parse(draft)])
    setDraft('')
    if (next.length !== groups.length) onChange(next)
  }
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-1">
      {groups.map((group) => (
        <span
          key={addressKey(group)}
          className="inline-flex items-center gap-0.5 rounded border border-gray-300 py-0.5 pl-1.5 pr-0.5 text-xs tabular-nums text-gray-800 dark:border-gray-600 dark:text-gray-100"
        >
          {group}
          <button
            type="button"
            aria-label={t('controlAddresses.removeGroup', 'Remove {{group}}', { group })}
            className="rounded p-0.5 text-gray-500 hover:bg-gray-200 hover:text-gray-800 dark:hover:bg-gray-700 dark:hover:text-gray-100"
            onClick={() => onChange(groups.filter((entry) => entry !== group))}
          >
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        type="text"
        aria-label={label}
        placeholder="+"
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
          else if (event.key === 'Escape') setDraft('')
        }}
        className="w-14 min-w-0 flex-1 rounded border border-transparent bg-transparent px-1 py-0.5 text-sm text-gray-800 hover:border-gray-300 focus:border-sky-500 focus:outline-none dark:text-gray-100 dark:hover:border-gray-600"
      />
    </div>
  )
}
