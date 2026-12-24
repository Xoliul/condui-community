import { getTrunkClampMeter } from '@/lib/eendraad/clampMeter'
import { getPositionZeroStack } from '@/lib/eendraad/trunkDeviceStems'
import { getRiserTrunkDevicePlacement, getTrunkDeviceBranchGapY } from './bottomUpBranchPass'
import type { BottomUpCircuitLayout } from './bottomUpLayout'
import { LAYOUT_CONSTANTS } from './bottomUpLayoutConstants'
import { getParkedCoilsRise } from './clampParkedCoils'
import { getTrunkDeviceMcbGap } from './trunkDeviceSpacing'
import type { BranchLayout, TrunkLayout } from './wireSegments'

/**
 * Height the waiting coils of a clamp meter on this circuit's trunk or riser reach to, with the frame's usual
 * margin. Undefined without coils stacked above such a meter: the ordinary bounds then hold.
 */
export function getTrunkMeterCoilsTopY(
  layout: BottomUpCircuitLayout,
  circuitLayouts: readonly BottomUpCircuitLayout[],
  branches: readonly BranchLayout[],
  trunks: readonly TrunkLayout[],
  mainBusY: number
): number | undefined {
  const { circuit, parentRcd, parentCircuit } = layout
  const meter = getTrunkClampMeter(circuit)
  const rise = meter ? getParkedCoilsRise(meter) : 0
  if (!meter || rise === 0) return undefined
  const own = branches.filter((branch) => branch.circuitId === circuit.id)
  const devices = (circuit.trunkDevices ?? []).filter((device) => !device.converterDcConnection)
  const placedY = getRiserTrunkDevicePlacement(circuit, own, meter, LAYOUT_CONSTANTS)?.y ??
    getTrunkDeviceBranchGapY(meter, devices, own, LAYOUT_CONSTANTS)
  const feedY = () => {
    if (!parentCircuit) {
      return parentRcd
        ? trunks.find((trunk) => trunk.protectionId === parentRcd.id)?.y ?? mainBusY - LAYOUT_CONSTANTS.RCD_TRUNK_OFFSET
        : mainBusY
    }
    const parentRows = branches.filter((branch) => branch.circuitId === parentCircuit.id)
    const busY = circuitLayouts.find((candidate) => candidate.circuit.id === parentCircuit.id)?.secondaryBusY
    if (busY != null && parentRows.some((branch) => branch.endpoints.length > 0)) return busY
    return parentRows.length ? Math.min(...parentRows.map((branch) => branch.branchY)) : mainBusY - LAYOUT_CONSTANTS.MCB_Y_OFFSET
  }
  const y = placedY ?? feedY() - LAYOUT_CONSTANTS.MCB_Y_OFFSET -
    getTrunkDeviceMcbGap(circuit, LAYOUT_CONSTANTS.TRUNK_DEVICE_MCB_GAP) -
    Math.max(0, getPositionZeroStack({ branches: circuit.branches, trunkDevices: devices }, 0).indexOf(meter)) *
      (LAYOUT_CONSTANTS.TRUNK_DEVICE_SPACING + LAYOUT_CONSTANTS.SYMBOL_SIZE)
  return y - rise - LAYOUT_CONSTANTS.SYMBOL_SIZE - 4
}
