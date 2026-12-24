import { memo, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Box, Images, FileText, Library, Lock, Paperclip } from 'lucide-react'
import {
  canExportProjectDocument,
  canRemoveProjectDocument,
  getProjectDocumentSizeBytes,
  PROJECT_DOCUMENT_DRAG_TYPE,
  type ProjectDocument,
} from '@/lib/documents/projectDocuments'
import { DomoticaIcon, WiringIcon } from '@/components/icons/UiIcons'
import { formatBytes } from '@/utils/formatBytes'
import { ExportToggle } from './ExportToggle'
import { MissingDocumentFile } from './MissingDocumentFile'
import { PdfPageCanvas } from './PdfPageCanvas'

const THUMBNAIL_WIDTH = 150

/** Miniature of a generated table document: header band and striped rows, optionally badged. */
function SheetThumbnail({ badge, badgeShape = 'circle' }: { badge?: ReactNode; badgeShape?: 'circle' | 'pill' }) {
  return (
    <div
      className="relative flex h-full w-[150px] flex-col gap-[3px] bg-white p-2 shadow-sm dark:bg-gray-900 dark:ring-1 dark:ring-gray-700"
      aria-hidden
    >
      <div className="mb-0.5 h-5 rounded-sm bg-sky-100 dark:bg-sky-900/60" />
      {Array.from({ length: 7 }, (_, index) => (
        <div
          key={index}
          className={`h-2 rounded-sm ${
            index % 2 === 0 ? 'bg-gray-200 dark:bg-gray-700' : 'bg-gray-100 dark:bg-gray-700/50'
          }`}
        />
      ))}
      {badge && (
        <div className="absolute inset-0 flex items-center justify-center">
          <div className={`flex h-14 ${badgeShape === 'pill' ? 'w-[88px]' : 'w-14'} items-center justify-center rounded-full bg-white/90 text-sky-600 shadow-md ring-1 ring-gray-200 dark:bg-gray-900/90 dark:text-sky-400 dark:ring-gray-600`}>
            {badge}
          </div>
        </div>
      )}
    </div>
  )
}

function TrikSourceThumbnail() {
  return (
    <svg
      viewBox="0 0 160 112"
      className="h-full w-full"
      aria-hidden="true"
      focusable="false"
    >
      <rect width="160" height="112" fill="#111827" />
      <g
        fill="none"
        stroke="#94a3b8"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.32"
        strokeWidth="2.5"
      >
        <path d="M8 56h144M24 56V30h18m-8 26v28h18m64-28V30h18m-8 26v28h20" />
        <circle cx="42" cy="30" r="3" fill="#111827" />
        <circle cx="52" cy="84" r="3" fill="#111827" />
        <circle cx="126" cy="30" r="3" fill="#111827" />
        <circle cx="150" cy="84" r="3" fill="#111827" />
        <rect x="20" y="49" width="10" height="14" rx="1" fill="#111827" />
        <rect x="106" y="49" width="10" height="14" rx="1" fill="#111827" />
      </g>
      <text
        x="80"
        y="95"
        fill="#f8fafc"
        stroke="#111827"
        strokeLinejoin="round"
        strokeWidth="7"
        paintOrder="stroke"
        textAnchor="middle"
        fontFamily="Arial Black, Arial, sans-serif"
        fontSize="94"
        fontWeight="900"
      >
        T
      </text>
    </svg>
  )
}

function DocumentThumbnail({ document }: { document: ProjectDocument }) {
  const [failed, setFailed] = useState(false)
  if (document.kind === 'sourceFile') {
    return <TrikSourceThumbnail />
  }
  if (document.kind === 'roomScanModel' || document.kind === 'roomScanPlacements') {
    const Icon = document.kind === 'roomScanModel' ? Box : Images
    return <SheetThumbnail badge={<Icon className="h-8 w-8" />} />
  }
  if (document.kind === 'junctionOverview') {
    return (
      <SheetThumbnail
        badgeShape="pill"
        badge={
          <span className="flex items-center gap-2">
            {[
              { symbol: 'terminal_strip', size: 56 },
              { symbol: 'junction_box', size: 38 },
            ].map(({ symbol, size }) => {
              // The source SVGs have different margins; normalize their visible symbol size.
              const mask = `url("/symbols/junction/${symbol}.svg") center / ${size}px ${size}px no-repeat`
              return (
                <span
                  key={symbol}
                  className="h-8 w-8 shrink-0 bg-current"
                  style={{ WebkitMask: mask, mask }}
                />
              )
            })}
          </span>
        }
      />
    )
  }
  if (document.kind === 'cableSchedule') {
    return <SheetThumbnail badge={<WiringIcon className="h-8 w-8 [&>svg]:block [&>svg]:h-full [&>svg]:w-full" />} />
  }
  if (document.kind === 'controlAddresses') {
    return <SheetThumbnail badge={<DomoticaIcon className="h-8 w-8 [&>svg]:block [&>svg]:h-full [&>svg]:w-full" />} />
  }
  if (document.kind === 'externalInfluences' || document.kind === 'shortCircuitCalculation') return <SheetThumbnail />
  if (document.missing) return <MissingDocumentFile />
  if (failed) return <FileText className="h-10 w-10 text-gray-300 dark:text-gray-600" />
  if (document.kind === 'image') {
    return (
      <img
        src={document.url}
        alt=""
        draggable={false}
        className="max-h-full max-w-full object-contain"
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <PdfPageCanvas
      document={document}
      pageNumber={1}
      width={THUMBNAIL_WIDTH}
      className="shadow-sm"
      onError={() => setFailed(true)}
    />
  )
}

export const DocumentCard = memo(function DocumentCard({
  document,
  selected,
  showSize = false,
  movable = false,
  exportable = true,
  onOpen,
  onDragStart,
  onDragEnd,
  onContextMenu,
}: {
  document: ProjectDocument
  selected: boolean
  /** Reveals the file size of documents that count toward project storage. */
  showSize?: boolean
  /** Can be dragged onto another category. */
  movable?: boolean
  /** The reader may export a PDF, so the export toggle does something. */
  exportable?: boolean
  onOpen: (id: string) => void
  onDragStart?: (id: string) => void
  onDragEnd?: () => void
  onContextMenu: (document: ProjectDocument, position: { x: number; y: number }) => void
}) {
  const { t, i18n } = useTranslation()
  const sizeVisible = showSize && document.origin === 'upload'
  const projectFileHint =
    document.kind === 'sourceFile'
      ? t('projectDocuments.originalSourceHint')
      : t('projectDocuments.projectFileHint')
  return (
    <div
      data-testid="project-document-card"
      draggable={movable}
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData(PROJECT_DOCUMENT_DRAG_TYPE, document.id)
        // Changing the page during dragstart makes Chrome cancel the drag; reveal targets next tick.
        window.setTimeout(() => onDragStart?.(document.id), 0)
      }}
      onDragEnd={() => onDragEnd?.()}
      onContextMenu={(event) => {
        event.preventDefault()
        onContextMenu(document, { x: event.clientX, y: event.clientY })
      }}
      className={`group relative flex flex-col overflow-hidden rounded-lg border bg-white shadow-sm transition hover:border-sky-400 hover:shadow dark:bg-gray-700 dark:hover:border-sky-400 ${
        selected
          ? 'border-sky-500 ring-2 ring-sky-500/40 dark:border-sky-400'
          : 'border-gray-300 dark:border-gray-500'
      }`}
    >
      <button
        type="button"
        aria-pressed={selected}
        data-testid={
          document.origin === 'builtIn' ? `project-document-open-${document.kind}` : undefined
        }
        onClick={() => onOpen(document.id)}
        className="flex flex-col text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500"
      >
        <div className="relative flex aspect-[4/3] items-start justify-center overflow-hidden bg-gray-100 p-2 dark:bg-gray-800">
          <DocumentThumbnail document={document} />
          {sizeVisible && (
            <div
              className="absolute inset-0 flex items-center justify-center bg-sky-500/25"
              data-testid="project-document-size"
            >
              <span className="rounded-full bg-sky-600 px-2.5 py-1 text-sm font-semibold tabular-nums text-white shadow">
                {formatBytes(getProjectDocumentSizeBytes(document), i18n.language)}
              </span>
            </div>
          )}
        </div>
        <div className="flex items-center gap-1.5 py-2 pl-2.5 pr-9">
          <span
            className="min-w-0 flex-1 truncate text-sm text-gray-800 dark:text-gray-100"
            title={document.name}
          >
            {document.name}
          </span>
          {(document.origin === 'builtIn' ||
            (document.origin === 'projectAsset' && !canRemoveProjectDocument(document))) && (
            <span
              className="shrink-0"
              title={
                document.origin === 'builtIn'
                  ? t('projectDocuments.builtInHint', 'Always part of the project')
                  : projectFileHint
              }
            >
              <Lock
                className="h-3.5 w-3.5 text-gray-400"
                aria-label={
                  document.origin === 'builtIn'
                    ? t('projectDocuments.builtInHint', 'Always part of the project')
                    : projectFileHint
                }
              />
            </span>
          )}
          {document.teamDocumentId && (
            <Library
              className="h-3.5 w-3.5 shrink-0 text-gray-400"
              aria-label={t('projectDocuments.teamLibrary.fromLibraryNote')}
            />
          )}
          {document.links.length > 0 && (
            <Paperclip
              className="h-3.5 w-3.5 shrink-0 text-gray-400"
              aria-label={t('projectDocuments.linkedTo')}
            />
          )}
        </div>
      </button>
      {exportable && canExportProjectDocument(document) && (
        <ExportToggle document={document} className="absolute bottom-1 right-1.5" compact />
      )}
    </div>
  )
})
