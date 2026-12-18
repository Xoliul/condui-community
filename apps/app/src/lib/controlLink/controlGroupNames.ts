import type { ControlSystem } from '@/types/schema'
import type { ProjectV2 } from '@/types/projectV2'
import { normalizeChannel } from './controlAddress'

/** Names the user gave to group addresses or functions, per system and then per address. */
export type ControlGroupNames = Partial<Record<ControlSystem, Record<string, string>>>

/** Connections without a system file their names under `other`. */
export const groupNameSystem = (system: ControlSystem | undefined): ControlSystem => system ?? 'other'

export function getControlGroupName(
  names: ControlGroupNames | undefined,
  system: ControlSystem | undefined,
  address: string,
): string | undefined {
  return names?.[groupNameSystem(system)]?.[address]
}

/**
 * Stores one name; an empty one keeps the group listed without a description, and null removes
 * it. The address is kept exactly as written.
 */
export function setControlGroupNameInProject(
  project: ProjectV2,
  system: ControlSystem | undefined,
  address: string,
  name: string | null | undefined,
): boolean {
  const key = normalizeChannel(address)
  if (key == null) return false
  const owner = groupNameSystem(system)
  const value = name == null ? undefined : name.trim()
  const all = project.project.controlGroupNames ?? {}
  if (all[owner]?.[key] === value) return false
  const entries = { ...all[owner] }
  if (value != null) entries[key] = value
  else delete entries[key]
  const next: ControlGroupNames = { ...all, [owner]: entries }
  if (Object.keys(entries).length === 0) delete next[owner]
  if (Object.keys(next).length === 0) delete project.project.controlGroupNames
  else project.project.controlGroupNames = next
  return true
}
