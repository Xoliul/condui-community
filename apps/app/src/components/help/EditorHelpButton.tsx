import { CircleHelp } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toggleHelp } from '@/handlers/help/helpActions'
import { HELP_UI_ATTRIBUTE } from '@/lib/help/helpTargets'
import { useHelpStore } from '@/stores/helpStore'

/** Top-bar entry. Deliberately labelled and outlined: an icon alone was too easy to miss. */
export function EditorHelpButton() {
  const { t } = useTranslation()
  const open = useHelpStore((state) => state.view !== 'closed')
  return (
    <button
      type="button"
      data-testid="editor-help-button"
      {...{ [HELP_UI_ATTRIBUTE]: '' }}
      onClick={() => toggleHelp('button')}
      aria-pressed={open}
      aria-label={t('help.button')}
      title={t('help.button')}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-md border border-sky-500 px-3 py-1.5 text-sm font-semibold transition-colors ${
        open
          ? 'bg-sky-600 text-white'
          : 'bg-sky-50 text-sky-800 hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-100 dark:hover:bg-sky-900/60'
      }`}
    >
      <CircleHelp className="h-4 w-4 shrink-0" aria-hidden />
      <span>{t('help.button')}</span>
    </button>
  )
}
