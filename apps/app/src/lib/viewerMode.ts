import { cloneValue } from '@/utils/cloneValue'
import type { ProjectAddress } from '@/types/schema'
import type { AssetModelV2 } from '@/types/projectV2'
import { isProjectDocumentAsset } from '@/lib/projectV2/documentAssets'
import {
  getProjectElectricalInstallation,
  getEditableProjectElectricalInstallation,
  type ProjectWithOptionalV2Electrical,
} from '@/lib/projectV2/electrical'

export type EditorMode = 'edit' | 'view'
export type ViewerAccessLevel = 'limited' | 'unlocked'

/** An outage permits local editing; a confirmed competing editor stays read-only. */
export function isProjectEditLeaseReadOnly(options: {
  enabled: boolean
  ready: boolean
  status: string
  offline: boolean
}): boolean {
  return options.enabled && options.ready && options.status !== 'held' && options.status !== 'creating' &&
    (!options.offline || options.status === 'blocked')
}

export type EditorCapabilities = {
  canEditProject: boolean
  canPlaceSymbols: boolean
  canDragItems: boolean
  canDeleteItems: boolean
  canEditProperties: boolean
  canUseRewireTools: boolean
  canEditFloorPlan: boolean
  canViewSensitiveProjectInfo: boolean
  canExportPdf: boolean
  canDownloadProject: boolean
  canUseComments: boolean
  canOpenSettings: boolean
  canOpenTutorial: boolean
}

export const editCapabilities: EditorCapabilities = {
  canEditProject: true,
  canPlaceSymbols: true,
  canDragItems: true,
  canDeleteItems: true,
  canEditProperties: true,
  canUseRewireTools: true,
  canEditFloorPlan: true,
  canViewSensitiveProjectInfo: true,
  canExportPdf: true,
  canDownloadProject: true,
  canUseComments: true,
  canOpenSettings: true,
  canOpenTutorial: true,
}

export const viewerCapabilities: EditorCapabilities = {
  canEditProject: false,
  canPlaceSymbols: false,
  canDragItems: false,
  canDeleteItems: false,
  canEditProperties: false,
  canUseRewireTools: false,
  canEditFloorPlan: false,
  canViewSensitiveProjectInfo: false,
  canExportPdf: false,
  canDownloadProject: false,
  canUseComments: true,
  canOpenSettings: false,
  canOpenTutorial: false,
}

export const unlockedViewerCapabilities: EditorCapabilities = {
  ...viewerCapabilities,
  canViewSensitiveProjectInfo: true,
  canExportPdf: true,
}

export const teamViewerCapabilities: EditorCapabilities = {
  ...viewerCapabilities,
  canViewSensitiveProjectInfo: true,
  canUseComments: true,
}

/** Cloud project over personal plan quota: view and export only. */
export const overQuotaCloudReadOnlyCapabilities: EditorCapabilities = {
  ...unlockedViewerCapabilities,
  canDownloadProject: true,
}

/** Another active editor owns the project lease: inspect only, without redacting team data. */
export const projectLeaseReadOnlyCapabilities: EditorCapabilities = {
  ...unlockedViewerCapabilities,
  canDownloadProject: true,
  canUseComments: true,
}

export function getEditorCapabilities(
  mode: EditorMode,
  viewerAccessLevel: ViewerAccessLevel = 'limited'
): EditorCapabilities {
  if (mode !== 'view') return editCapabilities
  return viewerAccessLevel === 'unlocked' ? unlockedViewerCapabilities : viewerCapabilities
}

export function parseViewerAccessLevel(value: string | null): ViewerAccessLevel {
  return value === 'unlocked' ? 'unlocked' : 'limited'
}

function redactedAddress(country = 'BE'): ProjectAddress {
  return {
    street: '',
    postalCode: '',
    city: '',
    country,
  }
}

type ViewerRedactableProject = ProjectWithOptionalV2Electrical & {
  project: {
    name?: string
    yearOfConstruction?: number
    meterEanCode?: string
    customer?: unknown
    inspectionAgency?: unknown
    importSources?: unknown
    installerOverride?: {
      name: string
      address: ProjectAddress
      signatureDataUrl: string | null
      logoDataUrl: string | null
    }
  }
  site?: {
    address?: ProjectAddress
  }
  assets?: AssetModelV2[]
}

export function anonymizeProjectForViewer<T extends ViewerRedactableProject>(project: T): T {
  const next = cloneValue(project)
  const country =
    getProjectElectricalInstallation(next)?.address.country || next.site?.address?.country || 'BE'

  next.project.name = 'Shared project'
  next.project.yearOfConstruction = undefined
  next.project.meterEanCode = undefined
  next.project.customer = undefined
  next.project.inspectionAgency = undefined
  next.project.importSources = undefined
  if (next.assets) next.assets = next.assets.filter((asset) => !isProjectDocumentAsset(asset))
  next.project.installerOverride = {
    name: '',
    address: redactedAddress(country),
    signatureDataUrl: null,
    logoDataUrl: null,
  }
  const installation = getEditableProjectElectricalInstallation(next)
  if (installation) installation.address = redactedAddress(country)
  if (next.site?.address) next.site.address = redactedAddress(country)

  return next
}

export function stripViewerOnlySensitiveAssets<T extends ViewerRedactableProject>(project: T): T {
  const next = cloneValue(project)

  if (next.project.installerOverride) {
    next.project.installerOverride = {
      ...next.project.installerOverride,
      signatureDataUrl: null,
      logoDataUrl: null,
    }
  }

  return next
}
