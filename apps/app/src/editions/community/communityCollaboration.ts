import type { CommandEnv, CommandInvocation } from '@/lib/commands/project'

interface PreparedRequest {
  requestId: string
  language: string
  env: CommandEnv
}

/** Only the capabilities read by shared editing code; Community never creates a bridge. */
interface CommandBridge {
  projectId: string
  assertCanEdit(): void
  prepare(project: unknown, batch: CommandInvocation[], label?: string): PreparedRequest
  enqueue(batch: CommandInvocation[], label: string | undefined, prepared: PreparedRequest): void
  undo(): boolean
  redo(): boolean
  canUndo(): boolean
  canRedo(): boolean
}

export function getCollabBridge(): CommandBridge | null {
  return null
}

export function getActiveCollabProject(): Pick<CommandBridge, 'projectId' | 'undo' | 'redo'> | null {
  return null
}

export function isCollaborativeProject(_projectId: string | null | undefined): boolean {
  return false
}

/** Preserve the storage boundary check without bundling the hosted collaboration client. */
export function isCollaborativeProjectError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === 'string' ? error : ''
  return message.includes('COLLAB_PROJECT_IS_COLLABORATIVE')
}
