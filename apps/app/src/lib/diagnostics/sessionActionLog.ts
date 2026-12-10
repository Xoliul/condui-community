/**
 * In-memory ring buffer of coarse-grained session actions for diagnostic submissions
 * (e.g. orphan auto-report). Not persisted; cleared when a project is loaded.
 */

const MAX_LINES = 60
const MAX_COMMAND_BATCHES = 40
const MAX_COMMANDS_PER_BATCH = 12
const lines: string[] = []
const commandTrail: ProjectCommandTrailEntry[] = []

export type ProjectCommandTrailEntry = {
  at: string
  commandIds: string[]
  source: string
  outcome: 'committed' | 'unchanged' | 'failed' | 'undo' | 'redo'
  failedCommandId?: string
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

/** Record command IDs and outcomes only; never retain command inputs or project data. */
export function recordProjectCommandTrailEntry(
  entry: Omit<ProjectCommandTrailEntry, 'at' | 'commandIds' | 'source'> & {
    commandIds?: readonly string[]
    source?: string
  },
): void {
  const commandIds = (entry.commandIds ?? []).slice(0, MAX_COMMANDS_PER_BATCH)
  const source = (entry.source ?? 'ui').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 40) || 'unknown'
  commandTrail.push({
    at: new Date().toISOString(),
    commandIds,
    source,
    outcome: entry.outcome,
    ...(entry.failedCommandId ? { failedCommandId: entry.failedCommandId.slice(0, 100) } : {}),
  })
  while (commandTrail.length > MAX_COMMAND_BATCHES) commandTrail.shift()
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
}
