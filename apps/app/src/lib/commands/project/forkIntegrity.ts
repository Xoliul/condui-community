import type { ProjectV2 } from '@/types/projectV2'
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { canEditOneWireForks, hasOneWireForks } from '@/lib/eendraad/oneWireForkProject'
import { getTrunkDeviceStem } from '@/lib/eendraad/trunkDeviceStems'
import { isRiserConverterDevice } from '@/lib/eendraad/oneWireRiserDevices'
import { circuitHasRootStems } from '@/lib/wires/riserStems'
import { CommandError } from './types'

/** Legacy adapters must not corrupt attachments while the remaining specialized
 * operations are being integrated. Check inside the transaction, before cables.
 */
export function assertForkEditsPreserveTopology(before: ProjectV2, after: ProjectV2): void {
  const old = new Map([...walkPanels(getProjectElectricalPanels(before))].flatMap(collectCircuits).map((circuit) => [circuit.id, circuit]))
  for (const circuit of [...walkPanels(getProjectElectricalPanels(after))].flatMap(collectCircuits)) {
    if (circuit === old.get(circuit.id) || !hasOneWireForks(circuit)) continue
    if (!canEditOneWireForks(circuit)) throw new CommandError('check_failed', 'This edit cannot preserve the fork connections', { reason: 'unsupported_fork' })
  }
}

/** Keep surviving root branches on their original side of unchanged trunk
 * devices when forks are moved, deleted or joined through legacy adapters.
 * A device's position counts the root rows of its own stem (`trunkDeviceStems.ts`), so the rows are compared per stem:
 * rows that join or leave another stem never move a device. A device after the last row of its stem stays last.
 */
export function reconcileForkTrunkPositions(before: ProjectV2, draft: ProjectV2): void {
  const old = new Map([...walkPanels(getProjectElectricalPanels(before))].flatMap(collectCircuits).map((circuit) => [circuit.id, circuit]))
  for (const circuit of [...walkPanels(getProjectElectricalPanels(draft))].flatMap(collectCircuits)) {
    const previous = old.get(circuit.id)
    if (!previous || !hasOneWireForks(previous) && !hasOneWireForks(circuit)) continue
    for (const device of circuit.trunkDevices ?? []) {
      if ((isRiserConverterDevice(device) || device.riserStem === 0) && device.trunkPosition === 0) continue // a converter heads its stem: its rows rise from it
      const stem = getTrunkDeviceStem(device)
      const beforeRoots = previous.branches?.filter((branch) => isOneWireRootRow(branch) && (branch.stem ?? 0) === stem) ?? []
      const roots = circuit.branches?.filter((branch) => isOneWireRootRow(branch) && (branch.stem ?? 0) === stem) ?? []
      if (beforeRoots.length === roots.length && beforeRoots.every((branch, index) => branch.id === roots[index]?.id)) continue
      const prior = previous.trunkDevices?.find((item) => item.id === device.id)
      if (!prior || prior.trunkPosition !== device.trunkPosition || getTrunkDeviceStem(prior) !== stem) continue // a device that changed riser was positioned by its command
      const following = beforeRoots.slice(prior.trunkPosition).find((branch) => roots.some((item) => item.id === branch.id))
      device.trunkPosition = following ? roots.findIndex((branch) => branch.id === following.id) : roots.length
      // Position 0 of a circuit with risers is the shared part: a device that sat between rows cannot silently join it.
      if (stem === 0 && prior.trunkPosition > 0 && device.trunkPosition === 0 && circuitHasRootStems(circuit))
        throw new CommandError('check_failed', 'This edit would move a device between the rows of the trunk onto the shared part of the risers', { reason: 'trunk_device_would_become_shared' })
    }
  }
}
