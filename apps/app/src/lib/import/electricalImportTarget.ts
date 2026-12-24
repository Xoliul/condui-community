import { ensureInstallationFeedTopology } from '@/lib/feedTopology'
import { createDefaultSupplyCable } from '@/lib/electrical/supplyCable'
import type { CableSpec, Installation, Panel, TrunkDevice } from '@/types/schema'
import type { ElectricalImportDocument } from '@/lib/electricalImport/types'

export function getElectricalImportInstallation({ installation }: ElectricalImportDocument) {
  return installation
}

type ApplyElectricalImportInstallationOptions = {
  installation: Installation
  panel: Panel
  voltageSystem: Installation['nominalVoltage']['system'] | null
  origin: Installation['mainSupply']['origin']
  supplyCable?: CableSpec
  supplyDevices: TrunkDevice[]
}

/** Sanctioned import boundary: replace scaffold installation facts with observed import facts. */
export function applyElectricalImportInstallation({
  installation,
  panel,
  voltageSystem,
  origin,
  supplyCable,
  supplyDevices,
}: ApplyElectricalImportInstallationOptions): void {
  if (voltageSystem) installation.nominalVoltage.system = voltageSystem
  installation.mainSupply.origin = origin
  installation.mainSupply.cable = supplyCable ?? createDefaultSupplyCable(installation.nominalVoltage.system)
  installation.mainSupply.supplyTrunkDevices = supplyDevices

  const topology = ensureInstallationFeedTopology(installation, [panel])
  topology.rootFeeds.forEach((feed) => {
    feed.trunkDevices = []
  })
  if (panel.gridView) {
    panel.gridView.slots = panel.gridView.slots.filter(
      ({ module }) => module.kind !== 'trunkDevice' || module.scope !== 'supply'
    )
    panel.gridView.supplyPanelSlots = []
    panel.gridView.supplyPanelVisible = false
  }
}

/** With several boards the document supply belongs to the first board only: shared devices
 * would sit upstream of every board. Call while that board is still the only panel. */
export function moveElectricalImportSupplyToBoard(installation: Installation, panel: Panel): void {
  const devices = installation.mainSupply.supplyTrunkDevices ?? []
  installation.mainSupply.supplyTrunkDevices = []
  applyElectricalImportBoardFeed({ installation, panels: [panel], panelId: panel.id, devices })
}

/** Writes the observed cable and devices onto one board's own root feed. */
export function applyElectricalImportBoardFeed({
  installation,
  panels,
  panelId,
  cable,
  devices,
}: {
  installation: Installation
  panels: Panel[]
  panelId: string
  cable?: CableSpec
  devices: TrunkDevice[]
}): void {
  const feed = ensureInstallationFeedTopology(installation, panels).rootFeeds.find(
    (candidate) => candidate.panelId === panelId
  )
  if (!feed) throw new Error('The imported board has no root supply feed.')
  if (cable) feed.cable = cable
  feed.trunkDevices = devices
}
