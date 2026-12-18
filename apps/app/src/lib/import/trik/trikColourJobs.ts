/**
 * Conductor colours of imported TRiK cables, applied to the wire runs after the legacy project has
 * been migrated: the colours of a core belong to a run, and a run is addressed by the anchor of its
 * wire. The mapper only records which wire a coloured Leiding belongs to (`TrikColourJob`).
 */
import { buildElectricalStructureSnapshot } from '@/lib/electricalStructure/builder'
import { isOneWireRootRow } from '@/lib/eendraad/parallelSwitching'
import { circuitWireNodeKind } from '@/lib/wires/circuitWireIdentity'
import { CoreEditError } from '@/lib/wires/coreColourEdits'
import { moveWireRunMember } from '@/lib/wires/conductorIdentity'
import { editWireRunAtAnchor } from '@/lib/wires/editWireRun'
import { getBranchStem } from '@/lib/wires/riserStems'
import { getTrunkDevicePath } from '@/lib/eendraad/trunkDeviceStems'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { editProjectWireRuns, findWireRunForAnchor } from '@/lib/projectV2/wireRuns'
import type { ProjectV2 } from '@/types/projectV2'
import type { CableSpec, Circuit, Panel } from '@/types/schema'
import { logger } from '@/lib/logger'
import { trikCoreColourEdits, type TrikColourNotice, type TrikCoreColour } from '@/lib/import/trik/trikCoreColours'

export type TrikColourTarget =
  /** The cable straight off the protection (and the shared trunk it feeds). */
  | { kind: 'stem' }
  /** A manual riser's own cable. */
  | { kind: 'riser'; stem: number }
  /** The wires into the symbols a Leiding further along the circuit feeds (one wire, or a shared stem). */
  | { kind: 'endpoint'; endpointIds: string[] }
  /** The file gives colours for a wire the model has no place for. */
  | { kind: 'missing' }

export type TrikColourJob = {
  circuitId: string
  protectionId: string
  target: TrikColourTarget
  cores: TrikCoreColour[]
  notices: TrikColourNotice[]
  /** The cable of an endpoint wire (its own Leiding's attributes); stem and riser cables are already stored. */
  cable?: CableSpec
  inTube?: boolean
}

export type TrikColourReport = {
  /** Jobs whose colours ended up on a wire run. */
  applied: number
  notices: TrikColourNotice[]
}

const reports = new WeakMap<object, TrikColourReport>()

/** What the colour import did to a project returned by the TRiK importer (for the import message). */
export function getTrikColourReport(project: object): TrikColourReport | undefined {
  return reports.get(project)
}

export function setTrikColourReport(project: object, report: TrikColourReport): void {
  reports.set(project, report)
}

function findCircuit(panels: readonly Panel[], circuitId: string): Circuit | undefined {
  for (const panel of panels) {
    const own = [...(panel.circuits ?? []), ...panel.protections.flatMap((protection) => protection.circuits ?? [])]
      .find((circuit) => circuit.id === circuitId)
    if (own) return own
    const nested = findCircuit(panel.subPanels ?? [], circuitId)
    if (nested) return nested
  }
  return undefined
}

function anchorsFor(
  job: TrikColourJob,
  circuit: Circuit,
  relationships: ReadonlyArray<{ from?: unknown; properties?: Record<string, unknown> }>,
): string[] {
  const prefix = `circuit:${circuit.id}:into:`
  const own = relationships.flatMap((relationship) => {
    const anchor = relationship.properties?.wireAnchor
    return typeof anchor === 'string' && anchor.startsWith(prefix) ? [{ anchor, from: String(relationship.from ?? '') }] : []
  })
  const { target } = job
  if (target.kind === 'stem') {
    // The wire out of the protection runs into the first device of the shared trunk, else into the first symbol of each root row.
    const firstDevice = getTrunkDevicePath(circuit, 0)[0]
    const targets = firstDevice
      ? [firstDevice.id]
      : (circuit.branches ?? []).filter((branch) => isOneWireRootRow(branch) && getBranchStem(branch) === 0).flatMap((branch) => {
        const first = branch.branchDevices?.[0]?.id ??
          branch.endpointIds.find((id) => !circuit.endpoints.find((endpoint) => endpoint.id === id)?.domoticaChildProps)
        return first ? [first] : []
      })
    const found = [...new Set(targets)].flatMap((id) => {
      const key = `${prefix}${circuitWireNodeKind(circuit, id)}:${id}:`
      return own.filter((entry) => entry.anchor.startsWith(key) && entry.anchor.endsWith(':AC')).map((entry) => entry.anchor)
    })
    return found.length > 0
      ? found
      : own.filter((entry) => entry.anchor.startsWith(`${prefix}open-end:protection:`) && !entry.anchor.includes(':riser-')).map((entry) => entry.anchor).slice(0, 1)
  }
  if (target.kind === 'endpoint') {
    return target.endpointIds.flatMap((id) => {
      const key = `${prefix}${circuitWireNodeKind(circuit, id)}:${id}:`
      return own.filter((entry) => entry.anchor.startsWith(key)).map((entry) => entry.anchor).slice(0, 1)
    })
  }
  if (target.kind === 'riser') {
    const first = circuit.branches?.find((branch) => isOneWireRootRow(branch) && getBranchStem(branch) === target.stem)?.endpointIds[0]
    if (first) {
      const key = `${prefix}${circuitWireNodeKind(circuit, first)}:${first}:`
      return own.filter((entry) => entry.anchor.startsWith(key)).map((entry) => entry.anchor)
    }
    return own.filter((entry) => entry.anchor.includes(`:riser-${target.stem}:`)).map((entry) => entry.anchor)
  }
  return []
}

const defaultCableFor = (circuit: Circuit, anchor: string): CableSpec =>
  (anchor.endsWith(':DC') ? circuit.domainWireOverrides?.DC?.cable : undefined) ?? circuit.cable

/**
 * Puts every job's colours on the run of its wire and shows them there. The flag and the colours go
 * on that wire's run only; a neighbouring wire keeps its cable and shows nothing.
 */
export function applyTrikCoreColours(project: ProjectV2, jobs: readonly TrikColourJob[]): TrikColourReport {
  const report: TrikColourReport = { applied: 0, notices: [] }
  if (jobs.length === 0) return report
  const panels = getProjectElectricalPanels(project)
  const relationships = buildElectricalStructureSnapshot(project).relationships as ReadonlyArray<{
    from?: unknown
    properties?: Record<string, unknown>
  }>
  for (const job of jobs) {
    report.notices.push(...job.notices)
    const circuit = findCircuit(panels, job.circuitId)
    const anchors = circuit ? anchorsFor(job, circuit, relationships) : []
    const anchor = anchors[0]
    if (!circuit || !anchor) {
      report.notices.push({ kind: 'colour_target_missing', colours: job.cores.length })
      continue
    }
    const shared = job.target.kind === 'stem' ? anchors : undefined
    const joined = job.target.kind === 'endpoint' ? anchors.slice(1) : []
    const defaultCable = defaultCableFor(circuit, anchor)
    try {
      editWireRunAtAnchor(project, anchor, defaultCable, {
        ...(job.cable ? { cable: job.cable } : {}),
        ...(job.inTube !== undefined ? { inTube: job.inTube } : {}),
        labels: { showConductorColours: true },
      }, undefined, shared)
      const run = findWireRunForAnchor(editProjectWireRuns(project), anchor)
      if (!run) {
        report.notices.push({ kind: 'colour_target_missing', colours: job.cores.length })
        continue
      }
      const { edits, unplaced } = trikCoreColourEdits(job.cores, run.conductors, run.cable)
      if (unplaced > 0) report.notices.push({ kind: 'colour_without_core', colours: unplaced })
      editWireRunAtAnchor(project, anchor, defaultCable, { cores: edits }, undefined, shared)
      // A Leiding that feeds several rows is one cable: its wires into them share the run (one stem).
      const runs = editProjectWireRuns(project)
      for (const member of joined) {
        const owner = findWireRunForAnchor(runs, member)
        if (owner && owner !== run) moveWireRunMember(owner, run, member)
        if (!run.members.includes(member)) run.members.push(member)
      }
      for (let index = runs.length - 1; index >= 0; index -= 1) if (runs[index]!.members.length === 0) runs.splice(index, 1)
      report.applied += 1
    } catch (error) {
      if (!(error instanceof CoreEditError)) throw error
      logger.warn('TRiK conductor colours skipped:', error.message)
      report.notices.push({ kind: 'colour_target_missing', colours: job.cores.length })
    }
  }
  return report
}
