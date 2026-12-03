import { isHouseholdInstallation } from '@/lib/installationProfile'
import { isOvercurrentProtectionType } from '@/lib/protectionKind'
import { selectProjectSupplyAssemblies } from '@/lib/projectV2/electrical'
import { isVirtualPanel } from '@/lib/supplyTaps/virtualPanel'
import { circuitUpstreamProtections } from '../../upstreamProtection'
import { getCircuitMinSegmentSection } from '../../circuitCableSection'
import { registerPrimitive } from './registry'
import type { CheckContext, CheckResult } from './common'
import { projectInstallation, projectPanels } from './common'

const SOCKET_RCD_LIMIT_A = 32
const PERSONAL_PROTECTION_MA = 30
const MINIMUM_SECTION_MM2 = 1.5
const LOAD_TYPES: readonly string[] = ['socket', 'light_point', 'fixed_appliance']

/** A finding on one circuit; identical findings merge into one issue for the installation. */
function circuitFinding(circuitId: string): CheckResult {
  return {
    passed: false,
    offenders: [{ kind: 'circuit', id: circuitId, viewHint: 'eendraad' }],
    mergeBucket: 'installation',
  }
}

/** Fails when no residual-current device of 30 mA or less sits upstream of the circuit. */
function require30mA(context: CheckContext, circuitId: string): CheckResult {
  const residual = circuitUpstreamProtections(context, circuitId)
    .filter((device) => device.type === 'RCD' || device.type === 'RCBO')
  if (residual.some((device) => device.sensitivityMa != null && device.sensitivityMa <= PERSONAL_PROTECTION_MA)) {
    return { passed: true }
  }
  // An RCD without an entered sensitivity is missing information, not a finding.
  if (residual.some((device) => device.sensitivityMa == null)) {
    return {
      passed: true,
      coverage: {
        status: 'missing-information',
        reason: 'upstream-rcd-sensitivity-not-entered',
        missingFacts: ['upstream RCD/RCBO residual-current sensitivity (mA)'],
      },
    }
  }
  return circuitFinding(circuitId)
}

function germanSocketRcd(context: CheckContext): CheckResult {
  const circuit = context.query.getCircuitById(context.scope.id)
  if (!circuit?.endpoints.some((endpoint) => endpoint.type === 'socket')) return { passed: true }
  const ratings = circuitUpstreamProtections(context, circuit.id)
    .filter((device) => isOvercurrentProtectionType(device.type))
    .flatMap((device) => device.ratingA ?? [])
  if (ratings.length && Math.min(...ratings) > SOCKET_RCD_LIMIT_A) return { passed: true }
  return require30mA(context, circuit.id)
}

function germanLightingRcd(context: CheckContext): CheckResult {
  const circuit = context.query.getCircuitById(context.scope.id)
  if (!isHouseholdInstallation(projectInstallation(context.project))) return { passed: true }
  if (!circuit?.endpoints.some((endpoint) => endpoint.type === 'light_point')) return { passed: true }
  return require30mA(context, circuit.id)
}

/** Type AC residual-current devices are not permitted in Germany. */
function germanRcdTypeAc(context: CheckContext): CheckResult {
  const circuit = context.query.getCircuitById(context.scope.id)
  if (!circuit?.endpoints.length) return { passed: true }
  const typeAc = circuitUpstreamProtections(context, circuit.id).some(
    (device) => (device.type === 'RCD' || device.type === 'RCBO') && device.residualCurrentType === 'AC',
  )
  return typeAc ? circuitFinding(circuit.id) : { passed: true }
}

/** Copper power and lighting circuits need at least 1.5 mm². */
function germanMinimumSection(context: CheckContext): CheckResult {
  const circuit = context.query.getCircuitById(context.scope.id)
  if (!circuit?.endpoints.some((endpoint) => LOAD_TYPES.includes(endpoint.type))) return { passed: true }
  const section =
    getCircuitMinSegmentSection(context.query, circuit.id, { domain: 'AC' }).minSection ?? circuit.cable?.sectionMm2
  if (!section || section >= MINIMUM_SECTION_MM2) return { passed: true }
  return circuitFinding(circuit.id)
}

/** A charging point needs 30 mA protection that also copes with DC fault current. */
function germanEvResidualProtection(context: CheckContext): CheckResult {
  const circuit = context.query.getCircuitById(context.scope.id)
  const chargers = circuit?.endpoints.filter((endpoint) => endpoint.symbol === 'ev') ?? []
  if (!circuit || !chargers.length) return { passed: true }
  const residual = circuitUpstreamProtections(context, circuit.id).filter(
    (device) =>
      (device.type === 'RCD' || device.type === 'RCBO') &&
      (device.sensitivityMa ?? Number.POSITIVE_INFINITY) <= PERSONAL_PROTECTION_MA &&
      device.residualCurrentType !== 'AC',
  )
  const dcCovered =
    residual.some((device) => device.residualCurrentType === 'B') ||
    chargers.every((endpoint) => endpoint.evChargerProps?.integratedDcResidualProtection === true)
  return residual.length && dcCovered ? { passed: true } : circuitFinding(circuit.id)
}

/** Each charging point has its own circuit. */
function germanEvDedicatedCircuit(context: CheckContext): CheckResult {
  const circuit = context.query.getCircuitById(context.scope.id)
  if (!circuit?.endpoints.some((endpoint) => endpoint.symbol === 'ev')) return { passed: true }
  const loads = circuit.endpoints.filter((endpoint) => LOAD_TYPES.includes(endpoint.type) || endpoint.symbol === 'ev')
  return loads.length > 1 ? circuitFinding(circuit.id) : { passed: true }
}

function containsSurgeProtection(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(containsSurgeProtection)
  if (!value || typeof value !== 'object') return false
  const record = value as Record<string, unknown>
  if (record.type === 'SPD' || record.protectionType === 'SPD' || record.symbol === 'spd') return true
  return Object.values(record).some(containsSurgeProtection)
}

function germanSurgeProtection(context: CheckContext): CheckResult {
  const panels = projectPanels(context.project)
  const mainPanel = panels.find((panel) => !isVirtualPanel(panel))
  // Reported once, on the first board, and only once something is connected.
  if (!mainPanel || context.scope.id !== mainPanel.id) return { passed: true }
  const connected = context.query.getCircuits()
    .some((circuit) => circuit.code !== 'PANEL' && circuit.endpoints.length > 0)
  if (!connected) return { passed: true }
  const places = [panels, projectInstallation(context.project), selectProjectSupplyAssemblies(context.project)]
  if (containsSurgeProtection(places)) return { passed: true }
  return { passed: false, offenders: [{ kind: 'board', id: mainPanel.id, viewHint: 'eendraad' }] }
}

registerPrimitive('germanSocketRcd', germanSocketRcd)
registerPrimitive('germanLightingRcd', germanLightingRcd)
registerPrimitive('germanSurgeProtection', germanSurgeProtection)
registerPrimitive('germanRcdTypeAc', germanRcdTypeAc)
registerPrimitive('germanMinimumSection', germanMinimumSection)
registerPrimitive('germanEvResidualProtection', germanEvResidualProtection)
registerPrimitive('germanEvDedicatedCircuit', germanEvDedicatedCircuit)
