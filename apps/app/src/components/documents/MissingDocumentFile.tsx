import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'

/** Stands in for a document whose stored file could not be found. */
export function MissingDocumentFile({ large = false }: { large?: boolean }) {
  const { t } = useTranslation()
  return (
    <div
      className="flex h-full w-full flex-col items-center justify-center gap-2 text-red-600 dark:text-red-400"
      data-testid="project-document-missing"
    >
      <X className={large ? 'h-24 w-24' : 'h-14 w-14'} strokeWidth={2.5} aria-hidden />
      <span className={large ? 'text-base font-medium' : 'text-xs font-medium'}>
        {t('projectDocuments.missingFile', 'File missing')}
      </span>
    </div>
  )
}
