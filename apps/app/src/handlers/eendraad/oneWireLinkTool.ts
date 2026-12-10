import { useSyncExternalStore } from 'react'
import { electricalLinkParallel } from '@/lib/commands/project/commands/electricalParallel'
import { isParallelContact } from '@/lib/eendraad/parallelSwitching'
import { type OneWireLinkMeaning, findSecondSourceOfPanel, locateLinkEntity, planOneWireLink, supplyLinkId } from '@/lib/eendraad/oneWireLinkInvocations'
import { applyCommandBatch, createDefaultCommandEnv, projectCommands } from '@/lib/commands/project'
import { CommandError, type CommandInvocation } from '@/lib/commands/project/types'
import { isSharedJunctionSymbol } from '@/lib/junctionIdentity'
import { logger } from '@/lib/logger'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { liveProjectSession } from '@/stores/liveProjectCommandSession'
import type { ProjectV2 } from '@/types/projectV2'

/**
 * The one-wire Link tool: while active, dragging a contact onto another contact or a load of the
 * same circuit puts it in parallel, and dragging a junction box, panel or terminal strip onto another
 * of its kind gives both one physical identity. `planOneWireLink` picks the meaning; the commands'
 * own checks decide which targets are valid, never a second set of rules. Design:
 * apps/app/docs/context/future/onewire-parallel-switching.md, "One link tool, four meanings".
 */

/** Hidden until the tool also covers control links, identities and the changeover. */
export function isOneWireLinkToolEnabled(): boolean {
  return import.meta.env.DEV || import.meta.env.VITE_E2E === '1' || import.meta.env.VITE_ENABLE_ONE_WIRE_LINK_TOOL === '1'
}

let active = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

function onKeyDown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  // A pending link goes first; a second Esc drops the tool.
  if (drag) setOneWireLinkDrag(null)
  else setOneWireLinkToolActive(false)
}

export function setOneWireLinkToolActive(next: boolean): void {
  if (next === active) return
  active = next
  if (!next && drag) setOneWireLinkDrag(null)
  if (next) window.addEventListener('keydown', onKeyDown, true)
  else window.removeEventListener('keydown', onKeyDown, true)
  emit()
}

/** Right-click drops the tool and cancels a drag in progress. True when the tool was active (the click then opens no menu). */
export function dropOneWireLinkTool(): boolean {
  if (!active) return false
  setOneWireLinkDrag(null)
  setOneWireLinkToolActive(false)
  return true
}

export function useOneWireLinkToolActive(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => active
  )
}

/** Why a drop target is refused, as the command's snake_case code. */
export type LinkTargetCheck = { ok: true } | { ok: false; code: string }

/** Runs the plan's commands on a copy of the project: the commands' own checks decide. */
function dryRun(project: ProjectV2, invocations: CommandInvocation[]): LinkTargetCheck {
  try {
    applyCommandBatch(project, projectCommands.parse(invocations), createDefaultCommandEnv())
    return { ok: true }
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    const reason = (error.details as { reason?: unknown } | undefined)?.reason
    return { ok: false, code: typeof reason === 'string' ? reason : error.code }
  }
}

function check(project: ProjectV2, sourceId: string, targetId: string): LinkTargetCheck {
  const plan = planOneWireLink(project, sourceId, targetId)
  if (!plan.ok) return plan
  // In parallel: the command check alone is enough and much cheaper than a dry run per pair.
  if (plan.meaning === 'parallel') {
    const result = electricalLinkParallel.check(project, { sourceEndpointId: sourceId, targetEndpointId: targetId })
    return result.ok ? { ok: true } : { ok: false, code: result.code }
  }
  return dryRun(project, plan.invocations)
}

/** Ids that can start a drag: contacts with a partner in their circuit, and junction boxes, panels or strips with another of their kind. */
export function getOneWireLinkSources(project: ProjectV2 | null | undefined): Set<string> {
  const sources = new Set<string>()
  if (!project) return sources
  const circuits = [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)
  const junctions = circuits.flatMap((circuit) => [...circuit.endpoints, ...(circuit.trunkDevices ?? []), ...(circuit.branches ?? []).flatMap((branch) => branch.branchDevices ?? [])])
    .filter((entity) => isSharedJunctionSymbol(entity.symbol))
  for (const junction of junctions) if (junctions.some((other) => other !== junction && other.symbol === junction.symbol)) sources.add(junction.id)
  for (const panel of walkPanels(getProjectElectricalPanels(project))) {
    const secondSource = findSecondSourceOfPanel(project, panel.id)
    if (secondSource && check(project, secondSource.id, supplyLinkId(panel.id)).ok) sources.add(secondSource.id)
  }
  for (const circuit of circuits) {
    for (const source of circuit.endpoints) {
      if (!isParallelContact(source)) continue
      if (circuit.endpoints.some((target) => target.id !== source.id && check(project, source.id, target.id).ok)) sources.add(source.id)
    }
  }
  return sources
}

/** Candidate drop targets for a source, with whether a drop links. Ids not in the map are not targets. */
export function getOneWireLinkTargets(project: ProjectV2 | null | undefined, sourceId: string): Map<string, LinkTargetCheck> {
  const targets = new Map<string, LinkTargetCheck>()
  if (!project) return targets
  // A board's direct inverter links onto that board's supply.
  const fedPanel = [...walkPanels(getProjectElectricalPanels(project))].find((panel) => findSecondSourceOfPanel(project, panel.id)?.id === sourceId)
  if (fedPanel) return targets.set(supplyLinkId(fedPanel.id), check(project, sourceId, supplyLinkId(fedPanel.id)))
  const source = locateLinkEntity(project, sourceId)
  if (!project || !source) return targets
  const candidates = isSharedJunctionSymbol(source.entity.symbol)
    ? [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)
      .flatMap((circuit) => [...circuit.endpoints, ...(circuit.trunkDevices ?? []), ...(circuit.branches ?? []).flatMap((branch) => branch.branchDevices ?? [])])
      .filter((entity) => entity.symbol === source.entity.symbol)
    : source.circuit?.endpoints ?? []
  for (const target of candidates) if (target.id !== sourceId) targets.set(target.id, check(project, sourceId, target.id))
  return targets
}

export function linkOneWire(project: ProjectV2 | null | undefined, sourceId: string, targetId: string, labels: Record<OneWireLinkMeaning, string>): boolean {
  const plan = project && planOneWireLink(project, sourceId, targetId)
  if (!plan || !plan.ok) return false
  try {
    liveProjectSession.execute(plan.invocations, { label: labels[plan.meaning] })
    return true
  } catch (error) {
    if (!(error instanceof CommandError)) throw error
    logger.warn('[ProjectCommand] rejected', { id: 'oneWireLink', code: error.code, message: error.message })
    return false
  }
}

/**
 * The link in progress, shared by every frame's layer so a drop may land in another frame. `drag`: the
 * source is being dragged; `click`: the source was tapped and the line follows the pointer until a target is tapped.
 */
export interface OneWireLinkDrag {
  sourceId: string
  targets: Map<string, LinkTargetCheck>
  overId: string | null
  mode: 'drag' | 'click'
}

/** What a tap does while a link is pending: link to a valid target, keep waiting on a refused one, cancel on the source or empty canvas. */
export type PendingLinkClick = { action: 'commit'; targetId: string } | { action: 'keep' } | { action: 'cancel' }

export function decidePendingLinkClick(pending: OneWireLinkDrag, hitId: string | null): PendingLinkClick {
  if (hitId === null || hitId === pending.sourceId) return { action: 'cancel' }
  return pending.targets.get(hitId)?.ok ? { action: 'commit', targetId: hitId } : { action: 'keep' }
}

let drag: OneWireLinkDrag | null = null

export function getOneWireLinkDrag(): OneWireLinkDrag | null {
  return drag
}
const dragListeners = new Set<() => void>()
type HitTester = (stagePoint: { x: number; y: number }, exclude: string) => { id: string; distance: number; line: boolean } | null
const hitTesters = new Set<HitTester>()

export function setOneWireLinkDrag(next: OneWireLinkDrag | null): void {
  drag = next
  dragListeners.forEach((listener) => listener())
}

export function useOneWireLinkDrag(): OneWireLinkDrag | null {
  return useSyncExternalStore(
    (listener) => {
      dragListeners.add(listener)
      return () => dragListeners.delete(listener)
    },
    () => drag
  )
}

/** Each frame's layer registers how to find a link spot under a stage point. */
export function registerOneWireLinkHitTester(tester: HitTester): () => void {
  hitTesters.add(tester)
  return () => hitTesters.delete(tester)
}

export function findOneWireLinkSpotAt(stagePoint: { x: number; y: number }, exclude: string): string | null {
  let best: { id: string; distance: number } | null = null
  for (const tester of hitTesters) {
    const hit = tester(stagePoint, exclude)
    if (hit && (!best || hit.distance < best.distance)) best = hit
  }
  return best?.id ?? null
}
