import { walkPanels } from '@/lib/panel/panelTree'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { getTerminalStripId } from '@/lib/terminalStrip/labels'
import type { Endpoint, TrunkDevice } from '@/types/schema'

type ProjectWithPanels = Parameters<typeof getProjectElectricalPanels>[0]
type Carrier =
  | { device: TrunkDevice; endpoint?: undefined }
  | { endpoint: Endpoint; device?: undefined }

export function setTerminalStripPanelOwner(
  project: ProjectWithPanels,
  deviceId: string,
  panelId: string | undefined,
  enclosureId?: string,
): boolean {
  const carriers: Array<{ carrier: Carrier; ownerPanelId: string }> = []
  let target: Carrier | undefined
  let targetOwnerPanelId: string | undefined
  const seenCircuitIds = new Set<string>()

  for (const ownerPanel of walkPanels(getProjectElectricalPanels(project))) {
    const circuits = [
      ...(ownerPanel.circuits ?? []),
      ...(ownerPanel.protections ?? []).flatMap((protection) => protection.circuits ?? []),
    ]
    for (const circuit of circuits) {
      if (seenCircuitIds.has(circuit.id)) continue
      seenCircuitIds.add(circuit.id)
      for (const device of circuit.trunkDevices ?? []) {
        if (!isTerminalStripDevice(device)) continue
        const carrier: Carrier = { device }
        carriers.push({ carrier, ownerPanelId: ownerPanel.id })
        if (device.id === deviceId) {
          target = carrier
          targetOwnerPanelId = ownerPanel.id
        }
      }
      // Endpoint strips are another carrier of the same physical strip.
      for (const endpoint of circuit.endpoints) {
        if (!isTerminalStripEndpoint(endpoint)) continue
        const carrier: Carrier = { endpoint }
        carriers.push({ carrier, ownerPanelId: ownerPanel.id })
        if (endpoint.id === deviceId) {
          target = carrier
          targetOwnerPanelId = ownerPanel.id
        }
      }
    }
  }

  if (!target || (enclosureId && target.endpoint)) return false
  const targetEntity = target.device ?? target.endpoint!
  let changed = false
  for (const entry of carriers) {
    const carrier = entry.carrier
    const entity = carrier.device ?? carrier.endpoint!
    if (
      carrier !== target &&
      !sameTerminalStripGroup(targetEntity, targetOwnerPanelId!, entity, entry.ownerPanelId)
    ) continue
    if (carrier.endpoint) {
      if (carrier.endpoint.terminalStripPanelId === panelId) continue
      if (panelId) carrier.endpoint.terminalStripPanelId = panelId
      else delete carrier.endpoint.terminalStripPanelId
      changed = true
      continue
    }
    const device = carrier.device
    if (enclosureId) {
      delete device.terminalStripPanelId
      device.panelMounting = { kind: 'auxiliary', enclosureId }
      changed = true
      continue
    }
    const removedMounting = device.panelMounting != null
    delete device.panelMounting
    if (device.terminalStripPanelId === panelId) {
      changed = changed || removedMounting
      continue
    }
    if (panelId) device.terminalStripPanelId = panelId
    else delete device.terminalStripPanelId
    changed = true
  }
  return changed
}

function sameTerminalStripGroup(
  target: TrunkDevice | Endpoint,
  targetPanelId: string,
  candidate: TrunkDevice | Endpoint,
  candidatePanelId: string,
): boolean {
  if (target.junctionAssetId && candidate.junctionAssetId)
    return target.junctionAssetId === candidate.junctionAssetId
  return (
    targetPanelId === candidatePanelId &&
    terminalStripIdentity(candidate) === terminalStripIdentity(target)
  )
}

export { sameTerminalStripGroup }

function isTerminalStripDevice(device: TrunkDevice): boolean {
  return device.type === 'terminal_strip' || device.symbol === 'terminal_strip'
}

function isTerminalStripEndpoint(endpoint: Endpoint): boolean {
  return endpoint.symbol === 'terminal_strip'
}

function terminalStripIdentity(device: TrunkDevice | Endpoint): string {
  return (getTerminalStripId(device) || device.id).trim().toUpperCase()
}
