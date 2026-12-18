/**
 * Project-wide stored visibility of the circuit wire and protection captions on the one-wire.
 *
 * A change writes the same per-circuit, per-section, per-output and wire-run flags that the wire
 * inspector edits, so the eyes there stay in step. Supply and earthing wires keep their own
 * settings. The display-only eye of the one-wire menu is `setOneWireCaptionDisplayInProject`.
 */
import { walkPanels } from '@/lib/panel/panelTree'
import { editProjectWireRuns } from '@/lib/projectV2/wireRuns'
import {
  getEditableProjectElectricalInstallation,
  getEditableProjectElectricalPanels,
} from '@/lib/projectV2/electrical'
import {
  PROTECTION_LABEL_KEYS,
  setProtectionLabelVisibility,
  type ProtectionLabelKind,
} from './oneWireProtectionLabels'
import type { OneWireCaptionKind } from './oneWireCaptionMask'
import type { ProjectV2 } from '@/types/projectV2'
import type { Panel } from '@/types/schema'

export const ONE_WIRE_LABEL_KINDS = [
  'cableSpec',
  'fireClass',
  'cableLength',
  'conductorColours',
  'phase',
  'rating',
  'rcd',
  'curve',
  'poles',
  'breakingCapacity',
] as const
export type OneWireLabelKind = (typeof ONE_WIRE_LABEL_KINDS)[number]
type WireLabelKind = Exclude<OneWireLabelKind, ProtectionLabelKind>

function isProtectionKind(kind: OneWireLabelKind): kind is ProtectionLabelKind {
  return kind in PROTECTION_LABEL_KEYS
}

type LabelFlags = {
  showPhaseLabel?: boolean
  hideWireLabel?: boolean
  showFireClassLabel?: boolean
  showWireLengthLabel?: boolean
  showConductorColours?: boolean
}

const FLAG: Record<WireLabelKind, keyof LabelFlags> = {
  phase: 'showPhaseLabel',
  cableSpec: 'hideWireLabel',
  fireClass: 'showFireClassLabel',
  cableLength: 'showWireLengthLabel',
  conductorColours: 'showConductorColours',
}

/** Every per-circuit layer below the wire run that stores caption flags. */
function circuitLabelTargets(panels: Panel[]) {
  const targets: { flags: LabelFlags; circuitId: string; isCircuit: boolean }[] = []
  for (const panel of walkPanels(panels)) {
    const circuits = [
      ...(panel.circuits ?? []),
      ...panel.protections.flatMap((protection) => protection.circuits ?? []),
    ]
    for (const circuit of circuits) {
      const narrower = [
        ...(circuit.sectionWireOverrides ?? []),
        ...Object.values(circuit.domainWireOverrides ?? {}),
        ...circuit.endpoints.flatMap((endpoint) => [
          ...(endpoint.domoticaProps?.endpointOutputWires ?? []),
          ...(endpoint.domoticaProps?.controlOutputWires ?? []),
        ]),
      ]
      targets.push({ flags: circuit, circuitId: circuit.id, isCircuit: true })
      for (const flags of narrower) {
        if (flags) targets.push({ flags, circuitId: circuit.id, isCircuit: false })
      }
    }
  }
  return targets
}

/** The circuit a wire run's flags belong to; busbar and supply runs are not part of the menu. */
function circuitIdOfRun(run: { members: string[]; medium?: string }): string | undefined {
  if (run.medium === 'busbar') return undefined
  return run.members.map((member) => /^circuit:([^:]+):/.exec(member)?.[1]).find(Boolean)
}

function circuitRefs(ids: Set<string>) {
  return [...ids].map((id) => ({ kind: 'circuit' as const, id }))
}

/**
 * Display-only: hides or shows one caption kind on every circuit wire through
 * `installation.oneWireHiddenCaptions`. No per-circuit choice is touched.
 */
export function setOneWireCaptionDisplayInProject(
  project: ProjectV2,
  caption: OneWireCaptionKind,
  visible: boolean
): { kind: 'installation'; id: string }[] {
  const installation = getEditableProjectElectricalInstallation(project)
  if (!installation) return []
  const hidden = installation.oneWireHiddenCaptions ?? []
  if (hidden.includes(caption) === !visible) return []
  const next = visible ? hidden.filter((kind) => kind !== caption) : [...hidden, caption]
  if (next.length) installation.oneWireHiddenCaptions = next
  else delete installation.oneWireHiddenCaptions
  return [{ kind: 'installation', id: 'electrical' }]
}

/** Returns the entities whose stored flags changed. */
export function setOneWireLabelVisibilityInProject(
  project: ProjectV2,
  kind: OneWireLabelKind,
  visible: boolean
): { kind: 'circuit' | 'protection' | 'trunkDevice'; id: string }[] {
  if (isProtectionKind(kind)) {
    return setProtectionLabelVisibility(getEditableProjectElectricalPanels(project), kind, visible)
  }
  const key = FLAG[kind]
  const changed = new Set<string>()
  // Showing cable specs restores the default placement: `false` on every layer would caption every
  // wire piece, so only explicit "hidden" flags are removed and extra captions are left alone.
  const restoresDefault = kind === 'cableSpec' && visible
  // Showing phases returns to automatic (no stored choice), so full phase sets stay unlabelled.
  const value = kind === 'cableSpec' ? !visible : kind === 'phase' && visible ? undefined : visible

  const write = (target: LabelFlags, next: boolean | undefined, circuitId: string) => {
    if (restoresDefault) {
      if (target[key] !== true) return
    } else if (target[key] === next) return
    if (restoresDefault || next === undefined) delete target[key]
    else target[key] = next
    changed.add(circuitId)
  }

  for (const target of circuitLabelTargets(getEditableProjectElectricalPanels(project))) {
    // Narrower layers fall back to the circuit again.
    write(target.flags, target.isCircuit ? value : undefined, target.circuitId)
  }

  if (kind === 'phase') return circuitRefs(changed)

  // A wire run's own flags win over the circuit's, and the wire inspector reads them.
  for (const run of editProjectWireRuns(project)) {
    const circuitId = circuitIdOfRun(run)
    if (!circuitId) continue
    const labels: LabelFlags = { ...run.labels }
    const before = labels[key]
    write(labels, value, circuitId)
    if (labels[key] !== before) run.labels = labels
  }
  return circuitRefs(changed)
}
