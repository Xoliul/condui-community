/**
 * Devices follow their rows when risers are created or joined (`trunkDeviceStems.ts` is the index space): a device
 * that only feeds rows moving to a new riser moves with them, a device that feeds staying rows stays, and a join
 * is refused when it would change which devices feed a row.
 */
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import type { Branch, Circuit, TrunkDevice } from '@/types/schema'
import { isRiserConverterDevice } from './oneWireRiserDevices'
import { getTrunkDevicePosition, getTrunkDeviceStem, getTrunkDevicesFeedingBranch, isSharedTrunkDevice } from './trunkDeviceStems'

export interface RehomeFailure { ok: false; code: string; message: string }

const isRoot = (branch: Branch): boolean => isOneWireRootRow(branch) && !branch.dcBusId

/**
 * `branches` are the circuit's branches before the rows in `moved` take stem `next`. Devices fed only by moved rows
 * (or whose stem loses every row) move to the new riser, positioned after the moved rows above them. A device on the
 * trunk's own stack that stays must keep a row above it, or it would become the shared part.
 */
export function rehomeDevicesForNewRiser(
  devices: TrunkDevice[] | undefined, branches: readonly Branch[], moved: ReadonlySet<string>, next: number,
): RehomeFailure | null {
  const rootsOf = (stem: number) => branches.filter((branch) => isRoot(branch) && (branch.stem ?? 0) === stem)
  const plan: Array<{ device: TrunkDevice; position: number }> = []
  for (const device of devices ?? []) {
    if (isSharedTrunkDevice(device)) continue
    const stem = getTrunkDeviceStem(device)
    const rows = rootsOf(stem)
    const position = getTrunkDevicePosition(device)
    const fed = rows.slice(position)
    const above = rows.slice(0, position)
    const staying = rows.some((row) => !moved.has(row.id))
    if (staying && !(fed.length > 0 && fed.every((row) => moved.has(row.id)))) {
      if (stem === 0 && above.length > 0 && above.every((row) => moved.has(row.id)))
        return { ok: false, code: 'row_above_trunk_device', message: 'Moving every row above a device on the trunk would put it on the shared part: move or remove that device first' }
      continue
    }
    plan.push({ device, position: above.filter((row) => moved.has(row.id)).length })
  }
  for (const { device, position } of plan) {
    device.riserStem = next
    device.trunkPosition = position
  }
  return null
}

export interface JoinPlan { ok: true; branches: Branch[]; devices: TrunkDevice[] }

/**
 * The circuit after `joinRisers`: empty risers (and the devices on them) vanish, the other riser rows follow the
 * trunk's rows in stem order, and the devices of a riser move to the trunk at the position of their rows. Refused
 * when a row would then be fed by a device that did not feed it before.
 */
export function planJoinRisers(circuit: Pick<Circuit, 'branches' | 'trunkDevices'>): JoinPlan | RehomeFailure {
  const branches = circuit.branches ?? []
  const vanishing = new Set<number>()
  for (const branch of branches) if (isRoot(branch) && (branch.stem ?? 0) > 0 && !branch.endpointIds.length) vanishing.add(branch.stem!)
  for (const branch of branches) if (isRoot(branch) && (branch.stem ?? 0) > 0 && branch.endpointIds.length) vanishing.delete(branch.stem!)
  const dropped = (branch: Branch) => isRoot(branch) && (branch.stem ?? 0) > 0 && vanishing.has(branch.stem!)
  const after: Branch[] = branches.filter((branch) => !dropped(branch)).map((branch) => {
    if (branch.forkFrom || branch.stem === undefined) return branch
    const { stem: _stem, ...rest } = branch
    return rest
  })
  const rowsBefore = (stem: number) => branches.filter((branch) => isRoot(branch) && !dropped(branch) && (branch.stem ?? 0) < stem).length
  const rowCount = (stem: number) => branches.filter((branch) => isRoot(branch) && !dropped(branch) && (branch.stem ?? 0) === stem).length
  const total = after.filter(isRoot).length
  const devices: TrunkDevice[] = []
  for (const device of circuit.trunkDevices ?? []) {
    const stem = getTrunkDeviceStem(device)
    if (stem > 0 && vanishing.has(stem)) continue
    const { riserStem: _riserStem, ...rest } = device
    if (stem > 0) devices.push({ ...rest, trunkPosition: rowsBefore(stem) + Math.min(getTrunkDevicePosition(device), rowCount(stem)) })
    else if (!isSharedTrunkDevice(device) && getTrunkDevicePosition(device) >= rowCount(0)) devices.push({ ...rest, trunkPosition: total }) // fed nothing: stays last
    else devices.push(device)
  }
  const feeders = (source: Pick<Circuit, 'branches' | 'trunkDevices'>, id: string) =>
    getTrunkDevicesFeedingBranch(source, id).map((device) => device.id).sort().join()
  // The rows of a riser's converter are its DC outputs: joining would end up with one converter feeding rows of another.
  if (devices.filter(isRiserConverterDevice).length > 1 || devices.some((device) => isRiserConverterDevice(device) && !circuit.trunkDevices?.some((old) => old.id === device.id && getTrunkDeviceStem(old) === 0)))
    return { ok: false, code: 'riser_converter', message: 'Joining would put the converter of a riser on the trunk: remove the converters of the risers first' }
  const joined = { branches: after, trunkDevices: devices }
  const unchanged = after.filter(isRoot).every((branch) => feeders(circuit, branch.id) === feeders(joined, branch.id))
  return unchanged ? { ok: true, branches: after, devices }
    : { ok: false, code: 'riser_rows_would_pass_trunk_device', message: 'Joining would let a device feed rows it does not feed now: move or remove the devices between rows or on risers first' }
}
