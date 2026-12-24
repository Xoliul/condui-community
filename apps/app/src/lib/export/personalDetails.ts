/**
 * "Hide personal details" PDF export: a drawing someone can post publicly. Board names, circuit
 * labels, notes and plan images are the drawing itself and stay.
 */
import i18n from '@/i18n'
import { anonymizeProjectForViewer } from '@/lib/viewerMode'
import { getEditableProjectElectricalInstallation } from '@/lib/projectV2/electrical'
import { buildTimestampedExportFilename } from './exportFilename'
import { normalizeExportOptions, type ExportContext, type ExportOptions } from './types'

function anonymizeProjectForExport(project: ExportContext['project']): ExportContext['project'] {
  const next = anonymizeProjectForViewer(project)
  next.project.name = ''
  // Undated symbols take this year in the install-date overlay; it is not printed otherwise.
  next.project.yearOfConstruction = project.project.yearOfConstruction
  next.project.installerHeading = undefined
  next.project.showConduiBranding = true
  const installation = getEditableProjectElectricalInstallation(next)
  if (installation) installation.address.country = ''
  return next
}

/**
 * The context the export renders from. Without a page reference resolver no QR code is drawn and
 * no share link gets created.
 */
export function exportContextForOptions(context: ExportContext, options: ExportOptions): ExportContext {
  if (!options.hidePersonalDetails) return context
  return {
    ...context,
    project: anonymizeProjectForExport(context.project),
    resolvePageReference: undefined,
    canCustomizeInfoBlock: false,
  }
}

/** The project name usually names a person or an address, so it stays out of the filename too. */
export function buildPdfExportFilename(
  projectName: string,
  options: ExportOptions,
  exportedAt?: Date,
): string {
  const name = options.hidePersonalDetails
    ? i18n.t('export.dialog.anonymousFilename', 'electrical-diagram')
    : projectName
  return buildTimestampedExportFilename(name, 'pdf', exportedAt)
}

/**
 * Options to prefill the next export with. Hiding personal details switches other options off
 * for that export only, so the user's own choices for them are remembered.
 */
export function rememberedExportOptions(options: ExportOptions): ExportOptions {
  return {
    ...normalizeExportOptions({ ...options, hidePersonalDetails: false }),
    hidePersonalDetails: options.hidePersonalDetails === true,
  }
}
