/// <reference lib="webworker" />

import { validateProjectWithCoverage } from '../lib/validation/core/engine'
import type { Issue, ValidationProject } from '../lib/validation/core/types'
import { validationRulePacks } from '../lib/validation/rules'
import validationI18n, { prepareValidationLanguage } from '../lib/validation/validationI18n'
import { collectJunctionValidationIssuesForEdition } from '@/lib/junction/junctionHostedHooks'

type ValidationRequest = {
  type: 'validate'
  id: number
  project: ValidationProject
  language: string
}

type ValidationResponse =
  | { type: 'result'; id: number; issues: Issue[] }
  | { type: 'error'; id: number; message: string }

const workerScope = self as unknown as DedicatedWorkerGlobalScope

async function handleValidationRequest(request: ValidationRequest): Promise<void> {
  try {
    // Select the language after the await so it and the synchronous run share one JS turn.
    await prepareValidationLanguage(request.language)
    const run = validateProjectWithCoverage(request.project, { packs: validationRulePacks() })
    // Missing execution evidence stays diagnostic; do not aggregate it into a user notice.
    const issues = [
      ...run.issues,
      ...collectJunctionValidationIssuesForEdition(request.project, validationI18n.t.bind(validationI18n)),
    ]
    workerScope.postMessage({ type: 'result', id: request.id, issues } satisfies ValidationResponse)
  } catch (error) {
    workerScope.postMessage({
      type: 'error',
      id: request.id,
      message: error instanceof Error ? error.message : String(error),
    } satisfies ValidationResponse)
  }
}

self.onmessage = (event: MessageEvent<ValidationRequest>) => {
  void handleValidationRequest(event.data)
}

export {}
