/**
 * Trunk device nodes of a circuit, split by the cable they sit on: the trunk's own vertical (stem 0) or the vertical
 * of a manual riser. Wires and hit zones of the trunk only see the first; each riser derives its own.
 */
import type { Circuit, TrunkDevice } from '@/types/schema'
import { circuitHasRootStems } from '@/lib/wires/riserStems'
import { getTrunkDeviceStem, getTrunkRowLocations, trunkDeviceFeedsRow } from '@/lib/eendraad/trunkDeviceStems'
import type { LayoutNode } from './layoutTree'
import { LAYOUT_CONSTANTS } from './bottomUpLayoutConstants'

const deviceOf = (node: LayoutNode): TrunkDevice | undefined => node.domainRef as TrunkDevice | undefined
const byYDescending = (a: LayoutNode, b: LayoutNode): number => b.bounds.y - a.bounds.y

/**
 * Where an inverter backup chain device stands: outwards from the circuit's protection, one device
 * spacing apart (canonical coordinates, where outwards is towards smaller x).
 */
export const getBackupChainDeviceX = (protectionX: number, index: number): number =>
  protectionX - (index + 1) * LAYOUT_CONSTANTS.SUPPLY_DEVICE_SPACING

/** Backup chain device nodes of a converter-backup circuit, from its protection outwards. */
export function getBackupChainNodes(mcbNode: LayoutNode): LayoutNode[] {
  const distance = (node: LayoutNode) => Math.abs(node.bounds.x - mcbNode.bounds.x)
  return getAllDeviceNodes(mcbNode).sort((a, b) => distance(a) - distance(b))
}

/** Where the cable beyond the chain starts: the outermost chain device, else the protection. */
export const getBackupChainTailX = (mcbNode: LayoutNode): number =>
  getBackupChainNodes(mcbNode).at(-1)?.bounds.x ?? mcbNode.bounds.x

/** The x span between a fed panel's symbol and the nearest element of the chain feeding it. */
export function getBackupFeedSpan(panelX: number, chain: Array<{ position: { x: number } }>): [number, number] {
  const nearest = chain.map((element) => element.position.x)
    .sort((a, b) => Math.abs(a - panelX) - Math.abs(b - panelX))[0] ?? panelX
  return [Math.min(panelX, nearest), Math.max(panelX, nearest)]
}

/** Whether a trunk device belongs to an inverter backup chain, which is drawn on a horizontal line. */
export function isBackupChainDevice(circuits: ReadonlyArray<{ circuit: Circuit }> | undefined, deviceId: string): boolean {
  return circuits?.some(({ circuit }) => circuit.supplySource?.kind === 'converter-backup' &&
    circuit.trunkDevices?.some((device) => device.id === deviceId)) ?? false
}

/** Whether a device stands on a supply tap. Taps move with a mirrored supply but are not flipped. */
export function isSupplyTapDevice(
  circuits: ReadonlyArray<{ circuit: Circuit }> | undefined,
  tapCircuitIds: ReadonlySet<string>,
  deviceId: string
): boolean {
  return tapCircuitIds.size > 0 && (circuits?.some(({ circuit }) => tapCircuitIds.has(circuit.id) &&
    circuit.trunkDevices?.some((device) => device.id === deviceId)) ?? false)
}

/** Layout elements of the devices on the trunk's own stack (every device of a circuit without riser devices). */
export function trunkOwnStackElements<T extends { trunkDeviceId?: string }>(circuit: Pick<Circuit, 'trunkDevices'>, elements: T[]): T[] {
  const onRiser = new Set((circuit.trunkDevices ?? []).filter((device) => getTrunkDeviceStem(device) > 0).map((device) => device.id))
  return onRiser.size ? elements.filter((element) => !element.trunkDeviceId || !onRiser.has(element.trunkDeviceId)) : elements
}

/** Device nodes on the trunk's own vertical, bottom to top. */
export function getOwnStackDeviceNodes(mcbNode: LayoutNode): LayoutNode[] {
  return mcbNode.children.filter((node) => node.type === 'trunkDevice' && (!deviceOf(node) || getTrunkDeviceStem(deviceOf(node)!) === 0)).sort(byYDescending)
}

/** Every trunk device node of the circuit, whatever cable it sits on. */
export function getAllDeviceNodes(mcbNode: LayoutNode): LayoutNode[] {
  return mcbNode.children.filter((node) => node.type === 'trunkDevice')
}

/** Device nodes on the vertical of riser `stem`, bottom to top. */
export function getRiserDeviceNodes(mcbNode: LayoutNode, stem: number): LayoutNode[] {
  return mcbNode.children.filter((node) => node.type === 'trunkDevice' && !!deviceOf(node) && getTrunkDeviceStem(deviceOf(node)!) === stem).sort(byYDescending)
}

/**
 * The device nodes a branch row hangs below, bottom to top. Without root stems that is every device lower on screen
 * than the row; with them it is what feeds the row (`trunkDeviceFeedsRow`), which keeps other stems' devices out.
 */
export function getFeedingDeviceNodes(mcbNode: LayoutNode, circuit: Circuit, branchNode: LayoutNode, ownNodes: LayoutNode[]): LayoutNode[] {
  if (!circuitHasRootStems(circuit)) return ownNodes.filter((node) => node.bounds.y > branchNode.bounds.y)
  const location = getTrunkRowLocations(circuit).get(branchNode.branchLayout?.storedBranchId ?? '')
  const all = mcbNode.children.filter((node) => node.type === 'trunkDevice').sort(byYDescending)
  return location ? all.filter((node) => !!deviceOf(node) && trunkDeviceFeedsRow(deviceOf(node)!, location)) : ownNodes.filter((node) => node.bounds.y > branchNode.bounds.y)
}
