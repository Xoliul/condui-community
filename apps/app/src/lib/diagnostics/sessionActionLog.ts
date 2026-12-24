/**
 * In-memory ring buffer of coarse-grained session actions for diagnostic submissions
 * (e.g. orphan auto-report); cleared when a project is loaded. Only the command trail is also
 * kept in browser storage, per project, so a reload does not lose what led to damage.
 */

const MAX_LINES = 60
const MAX_COMMAND_BATCHES = 40
const MAX_COMMANDS_PER_BATCH = 12
const lines: string[] = []
const commandTrail: ProjectCommandTrailEntry[] = []
let trailSequence = 0
let logEpoch = 0

const STORED_TRAIL_KEY = 'eendra-command-trail'
const MAX_STORED_PROJECTS = 5
const MAX_STORED_ENTRIES = 20
/** What storage held for a project before this load first wrote to it. */
const previousTrails = new Map<string, ProjectCommandTrailEntry[]>()

const MAX_DETAIL_LENGTH = 120
/** Keys whose value is an enum or library id, never something a user typed. */
const DETAIL_VALUE_KEYS = new Set(['operation', 'action', 'type', 'kind', 'mode', 'scope', 'symbolId'])
/** Objects whose own key names are schema fields worth naming. */
const DETAIL_NESTED_KEYS = new Set([
  'changes', 'patch', 'set', 'edits', 'actions', 'wireEdits', 'installation', 'refs', 'target',
])
const DETAIL_KEY = /^[A-Za-z][A-Za-z0-9_]{0,40}$/
const DETAIL_ENUM = /^[A-Za-z][A-Za-z0-9_-]{0,40}$/

export type ProjectCommandTrailEntry = {
  at: string
  commandIds: string[]
  source: string
  outcome: 'committed' | 'unchanged' | 'failed' | 'undo' | 'redo'
  failedCommandId?: string
  /** Structure of the command input: key names and enum values only. */
  detail?: string
}

export type SessionActionEntry = {
  at: string
  line: string
}

export function recordSessionAction(line: string): void {
  const entry = `${new Date().toISOString()} ${line}`
  lines.push(entry)
  while (lines.length > MAX_LINES) lines.shift()
}

function describeInput(input: unknown, depth = 0): string {
  if (!input || typeof input !== 'object' || depth > 3) return ''
  if (Array.isArray(input)) {
    return [...new Set(input.slice(0, 8).map((item) => describeInput(item, depth + 1)))]
      .filter(Boolean)
      .join(' | ')
  }
  return Object.entries(input)
    .flatMap(([key, value]) => {
      if (value === undefined || !DETAIL_KEY.test(key)) return []
      if (DETAIL_VALUE_KEYS.has(key)) {
        if (typeof value === 'string') return DETAIL_ENUM.test(value) ? [`${key}=${value}`] : [key]
      }
      if (DETAIL_VALUE_KEYS.has(key) || DETAIL_NESTED_KEYS.has(key)) {
        const nested = describeInput(value, depth + 1)
        return nested ? [`${key}{${nested}}`] : [key]
      }
      return [key]
    })
    .join(' ')
}

/**
 * What a command batch did, as structure only: input key names, plus values of the enum-like
 * keys above. Names, labels, notes, addresses, numbers and entity ids are never included.
 */
export function describeCommandInputs(inputs: readonly unknown[]): string {
  return [...new Set(inputs.slice(0, MAX_COMMANDS_PER_BATCH).map((input) => describeInput(input)))]
    .filter(Boolean)
    .join('; ')
    .slice(0, MAX_DETAIL_LENGTH)
}

type StoredTrail = { projectId: string; entries: ProjectCommandTrailEntry[] }

function readStoredTrails(): StoredTrail[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORED_TRAIL_KEY) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter(
      (item): item is StoredTrail =>
        !!item && typeof item.projectId === 'string' && Array.isArray(item.entries)
    )
  } catch {
    return []
  }
}

function persistTrailEntry(projectId: string, entry: ProjectCommandTrailEntry): void {
  const stored = readStoredTrails()
  const own = stored.find((item) => item.projectId === projectId)?.entries ?? []
  if (!previousTrails.has(projectId)) previousTrails.set(projectId, own)
  const next = [
    { projectId, entries: [...own, entry].slice(-MAX_STORED_ENTRIES) },
    ...stored.filter((item) => item.projectId !== projectId),
  ].slice(0, MAX_STORED_PROJECTS)
  try {
    localStorage.setItem(STORED_TRAIL_KEY, JSON.stringify(next))
  } catch {
    // Storage may be blocked or full; diagnostics then only cover this load.
  }
}

/** The last commands run on this project before the current load, in this browser. */
export function getPreviousSessionTrail(projectId: string): ProjectCommandTrailEntry[] {
  return (
    previousTrails.get(projectId) ??
    readStoredTrails().find((item) => item.projectId === projectId)?.entries ??
    []
  ).slice(-MAX_STORED_ENTRIES)
}

/** Changes on every project load. */
export function getSessionLogEpoch(): number {
  return logEpoch
}

export function getProjectCommandTrailSequence(): number {
  return trailSequence
}

/** Trail entries recorded after `sequence` that are still in the buffer. */
export function getProjectCommandTrailSince(sequence: number): ProjectCommandTrailEntry[] {
  const count = Math.min(trailSequence - sequence, commandTrail.length)
  return count > 0 ? getProjectCommandTrail(count) : []
}

/** Record command IDs, outcomes and input structure; never retain input values or project data. */
export function recordProjectCommandTrailEntry(
  entry: Omit<ProjectCommandTrailEntry, 'at' | 'commandIds' | 'source'> & {
    commandIds?: readonly string[]
    source?: string
  },
  projectId?: string,
): void {
  const commandIds = (entry.commandIds ?? []).slice(0, MAX_COMMANDS_PER_BATCH)
  const source = (entry.source ?? 'ui').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) || 'unknown'
  const record: ProjectCommandTrailEntry = {
    at: new Date().toISOString(),
    commandIds,
    source,
    outcome: entry.outcome,
    ...(entry.failedCommandId ? { failedCommandId: entry.failedCommandId.slice(0, 100) } : {}),
    ...(entry.detail ? { detail: entry.detail.slice(0, MAX_DETAIL_LENGTH) } : {}),
  }
  commandTrail.push(record)
  trailSequence += 1
  while (commandTrail.length > MAX_COMMAND_BATCHES) commandTrail.shift()
  // Automatic repairs and no-op drags would push the real cause out of the small stored trail.
  if (projectId && record.outcome !== 'unchanged') persistTrailEntry(projectId, record)
}

export function getProjectCommandTrail(limit = MAX_COMMAND_BATCHES): ProjectCommandTrailEntry[] {
  return commandTrail.slice(-Math.max(0, Math.min(limit, MAX_COMMAND_BATCHES))).map((entry) => ({
    ...entry,
    commandIds: [...entry.commandIds],
  }))
}

export function getSessionActionEntries(): SessionActionEntry[] {
  return lines.map((line) => {
    const space = line.indexOf(' ')
    if (space <= 0) {
      return { at: '', line }
    }
    return {
      at: line.slice(0, space),
      line: line.slice(space + 1),
    }
  })
}

export function getSessionActionLogText(): string {
  return lines.length > 0
    ? lines.join('\n')
    : '(Log unexpectedly empty — no entries since last project load.)'
}

export function clearSessionActionLog(): void {
  lines.length = 0
  commandTrail.length = 0
  previousTrails.clear()
  logEpoch += 1
}
