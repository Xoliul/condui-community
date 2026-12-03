import type { RuleDef, RulePack, ScopeType } from '../../core/types'

const definitions: Array<[string, string, ScopeType, string, string]> = [
  ['socket-rcd', 'germanSocketRcd', 'circuit', 'DIN VDE 0100-410', '0100-410, 411.3.3'],
  ['lighting-rcd', 'germanLightingRcd', 'circuit', 'DIN VDE 0100-410', '0100-410, 411.3.4'],
  ['surge-protection', 'germanSurgeProtection', 'board', 'DIN VDE 0100-443', '0100-443, 443.4'],
  ['rcd-type-ac', 'germanRcdTypeAc', 'circuit', 'DIN VDE 0100-530', '0100-530, 531.3.3'],
  ['minimum-section', 'germanMinimumSection', 'circuit', 'DIN VDE 0100-520', '0100-520'],
  ['ev-residual-protection', 'germanEvResidualProtection', 'circuit', 'DIN VDE 0100-722', '0100-722'],
  ['ev-dedicated-circuit', 'germanEvDedicatedCircuit', 'circuit', 'DIN VDE 0100-722', '0100-722'],
]

const rules: RuleDef[] = definitions.map(([id, check, scope, standard, section]) => ({
  id: `de.vde0100.basic.${id}`,
  title: id,
  severity: 'warning',
  appliesTo: [scope],
  checks: [{ name: check }],
  message: `validation.rules.de.vde0100.basic.${id}.message`,
  details: `validation.rules.de.vde0100.basic.${id}.details`,
  remediation: `validation.rules.de.vde0100.basic.${id}.remediation`,
  citations: [{ code: 'VDE', title: standard, section }],
  tags: ['germany', 'basic'],
}))

/** A few basic checks for German installations. This is not a DIN VDE verification. */
export const deVdeBasic: RulePack = {
  id: 'de.vde0100.basic',
  jurisdiction: 'DE',
  version: '1',
  effectiveFrom: 1900,
  metadata: {
    name: 'Germany, basic checks',
    description: 'Residual-current and surge protection, cable minimum, EV charging',
    author: 'Condui',
    source: 'DIN VDE 0100',
  },
  rules,
}
