import type { ProjectV2 } from '@/types/projectV2'
import type { Endpoint, PlanWireRoute } from '@/types/schema'
import { getProjectElectricalPanels } from '@/lib/projectV2/electrical'
import { replacePlanWireRoutesForProject, selectProjectPlanWireRoutes } from '@/lib/projectV2/planWiring'
import { cloneValue } from '@/utils/cloneValue'
import { editProjectWireRuns } from '@/lib/projectV2/wireRuns'
import { collectCircuits, walkPanels } from '@/lib/panel/panelTree'
import { followProjectWireAnchorReferences, rekeyWireRunMember } from '@/lib/wires/wireAnchorMutation'

/** What the new entry owns itself: its identity and its new place. Everything else is the symbol's. */
const PLACE_FIELDS: ReadonlySet<string> = new Set(['id', 'label', 'domoticaChildProps', 'converterDcConnection', 'placements'])

/**
 * Some moves store a symbol under a new id (symbols on a domotica output). Call this while both
 * exist: the new entry takes over the symbol's own settings (a junction box keeps its name and
 * connections), and what pointed at the old id follows: the cable running into it, junction
 * connections, plan traces, legs starting after it and the switches controlling it.
 *
 * `traces` are the plan traces from before the new entry was added: while both entries share the
 * placements, plan healing drops the traces of one of them.
 */
export function followReplacedEndpoint(
  project: ProjectV2, previousId: string, nextId: string, traces: readonly PlanWireRoute[]
): void {
  const circuits = [...walkPanels(getProjectElectricalPanels(project))].flatMap(collectCircuits)
  const circuit = circuits.find((candidate) => candidate.endpoints.some((endpoint) => endpoint.id === nextId))
  if (!circuit) return
  const next = circuit.endpoints.find((endpoint) => endpoint.id === nextId)!
  const previous = circuits.flatMap((candidate) => candidate.endpoints).find((endpoint) => endpoint.id === previousId)
  if (previous && (previous.domoticaChildProps || next.domoticaChildProps)) {
    for (const [key, value] of Object.entries(previous)) {
      if (!PLACE_FIELDS.has(key)) Object.assign(next, { [key]: value })
    }
    keepOwnOutputSettings(previous, next)
  }
  followCableReferences(project, previousId, nextId, circuit.id, traces)
  followLegsAndControls(circuit.endpoints, previousId, next)
}

/**
 * The new place comes with a neighbour's channel, groups and button addresses. The symbol keeps its
 * own while it stays on its module, and starts without them on another one.
 */
function keepOwnOutputSettings(previous: Endpoint, next: Endpoint): void {
  if (!next.domoticaChildProps) return
  const { channel: _channel, groups: _groups, buttonAddresses: _buttons, ...place } = next.domoticaChildProps
  const own = previous.domoticaChildProps?.parentEndpointId === place.parentEndpointId ? previous.domoticaChildProps : undefined
  next.domoticaChildProps = {
    ...place,
    ...(own?.channel !== undefined ? { channel: own.channel } : {}),
    ...(own?.groups ? { groups: own.groups } : {}),
    ...(own?.buttonAddresses ? { buttonAddresses: own.buttonAddresses } : {}),
  }
}

function followCableReferences(
  project: ProjectV2, previousId: string, nextId: string, circuitId: string, traces: readonly PlanWireRoute[]
): void {
  const into = new RegExp(`^circuit:[^:]+:into:endpoint:${previousId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:(AC|DC)$`)
  const replacements = new Map<string, string>()
  const follow = (anchor: string | undefined) => {
    const domain = anchor ? into.exec(anchor)?.[1] : undefined
    if (domain) replacements.set(anchor!, `circuit:${circuitId}:into:endpoint:${nextId}:${domain}`)
  }
  for (const asset of project.disciplines.electrical?.junctionAssets ?? []) {
    for (const termination of asset.terminations) follow(termination.core.wireAnchor)
    for (const entry of asset.box?.entryAssignments ?? []) follow(entry.wireAnchor)
  }
  for (const route of traces) [route.wireAnchor, ...(route.wireAnchorAliases ?? [])].forEach(follow)
  const runs = editProjectWireRuns(project)
  for (const run of runs) run.members.forEach(follow)
  for (const [from, to] of replacements) {
    for (const run of runs) if (run.members.includes(from)) rekeyWireRunMember(run, from, to)
  }
  const end = (ref: PlanWireRoute['from']) => (ref.endpointId === previousId ? { ...ref, endpointId: nextId } : ref)
  if (traces.some((route) => route.from.endpointId === previousId || route.to.endpointId === previousId)) {
    replacePlanWireRoutesForProject(project, traces.map((route) => ({
      ...route,
      from: end(route.from),
      to: end(route.to),
      ...(route.wireAnchorAliases
        ? { wireAnchorAliases: route.wireAnchorAliases.map((anchor) => replacements.get(anchor) ?? anchor) }
        : {}),
    })))
  }
  followProjectWireAnchorReferences(project, replacements)
}

function followLegsAndControls(endpoints: Endpoint[], previousId: string, next: Endpoint): void {
  const place = next.domoticaChildProps
  // Control links are circuit-local; a symbol that changes circuit loses them with the old entry.
  const stayed = endpoints.some((endpoint) => endpoint.id === previousId)
  for (const endpoint of endpoints) {
    const child = endpoint.domoticaChildProps
    // A leg follows its starting symbol only while both stay on one output.
    if (endpoint.id !== next.id && child?.fork?.afterEndpointId === previousId && place && child.parentEndpointId === place.parentEndpointId &&
      child.outputGroup === place.outputGroup && child.outputIndex === place.outputIndex)
      endpoint.domoticaChildProps = { ...child, fork: { ...child.fork, afterEndpointId: next.id } }
    if (stayed && endpoint.controlledEndpointIds?.includes(previousId))
      endpoint.controlledEndpointIds = endpoint.controlledEndpointIds.map((id) => (id === previousId ? next.id : id))
  }
}

/**
 * Symbols that keep their id but move to another circuit (a domotica output's loads moving into the
 * circuit of a protection placed on that output). Wire identity is circuit-scoped, so what pointed at
 * `circuit:<old>:into:endpoint:<id>` follows: junction connections, wire runs, plan routes and their aliases.
 */
export function followEndpointsIntoCircuit(
  project: ProjectV2, endpointIds: readonly string[], previousCircuitId: string, nextCircuitId: string
): void {
  if (!endpointIds.length || previousCircuitId === nextCircuitId) return
  const ids = new Set(endpointIds)
  const into = /^circuit:([^:]+):into:endpoint:(.+):(AC|DC)$/
  const replacements = new Map<string, string>()
  const follow = (anchor: string | undefined) => {
    const match = anchor ? into.exec(anchor) : null
    if (match && match[1] === previousCircuitId && ids.has(match[2]!))
      replacements.set(anchor!, `circuit:${nextCircuitId}:into:endpoint:${match[2]}:${match[3]}`)
  }
  for (const asset of project.disciplines.electrical?.junctionAssets ?? []) {
    for (const termination of asset.terminations) follow(termination.core.wireAnchor)
    for (const entry of asset.box?.entryAssignments ?? []) follow(entry.wireAnchor)
  }
  const routes = selectProjectPlanWireRoutes(project)
  for (const route of routes) [route.wireAnchor, ...(route.wireAnchorAliases ?? [])].forEach(follow)
  const runs = editProjectWireRuns(project)
  for (const run of runs) run.members.forEach(follow)
  for (const [from, to] of replacements) {
    for (const run of runs) if (run.members.includes(from)) rekeyWireRunMember(run, from, to)
  }
  if (routes.some((route) => route.wireAnchorAliases?.some((anchor) => replacements.has(anchor)))) {
    replacePlanWireRoutesForProject(project, routes.map((route) => ({
      ...cloneValue(route),
      ...(route.wireAnchorAliases
        ? { wireAnchorAliases: route.wireAnchorAliases.map((anchor) => replacements.get(anchor) ?? anchor) }
        : {}),
    })))
  }
  followProjectWireAnchorReferences(project, replacements)
}
