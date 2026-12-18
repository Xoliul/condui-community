import { registerPrimitive } from './registry'
import type { CheckContext, Issue } from './common'
import { i18n, projectInstallation, validationProtectionLabel } from './common'
import {
  downstreamRatedHigher,
  overcurrentSelectivityPairs,
  type SelectivityMember,
} from '../../overcurrentSelectivityPairs'
import { evaluateOvercurrentSelectivity } from '@/lib/shortCircuit/overcurrentSelectivity'

/** "Q1 (B16)", or just "B16" without a label; "[unnamed protection]" when nothing is known. */
function deviceName(device: SelectivityMember): string {
  const { curve, ratingA } = device.device
  const rating = ratingA != null ? `${curve && curve !== 'unknown' ? curve : ''}${ratingA}` : ''
  const label = device.label?.trim()
  if (label && rating) return `${label} (${rating})`
  return label || rating || validationProtectionLabel(undefined)
}

/**
 * Overcurrent selectivity: a downstream breaker or fuse should trip before its upstream device.
 * Reports only clear overload failures (rating ratio below 1.45/1.13), one issue per downstream
 * device on the board that holds it. Short-circuit selectivity needs the fault level and is shown
 * in the short-circuit document; nearly every breaker pair is only partly selective there.
 * Params carry the rule identity because the same check serves several rule packs.
 */
function overcurrentSelectivity(context: CheckContext, params?: Record<string, unknown>): Issue[] {
  const { scope, project } = context
  if (scope.type !== 'board') return []
  const ruleId = String(params?.ruleId ?? 'be.areibook1.2025.overcurrent-selectivity')
  const jurisdiction = String(params?.jurisdiction ?? projectInstallation(project)?.address?.country ?? 'BE')
  const rulesetVersion = String(params?.rulesetVersion ?? '2025')
  const issues: Issue[] = []
  const reported = new Set<string>()
  for (const pair of overcurrentSelectivityPairs(context)) {
    if (pair.boardId !== scope.id || reported.has(pair.downstream.id)) continue
    // The BE pack's cascade-protection rule already reports a downstream device rated higher.
    if (ruleId.startsWith('be.') && downstreamRatedHigher(pair)) continue
    const result = evaluateOvercurrentSelectivity(pair.upstream.device, pair.downstream.device)
    if (!result) continue
    // Short-circuit selectivity depends on the fault level: the short-circuit document shows it.
    if (result.overload !== 'not-selective') continue
    reported.add(pair.downstream.id)
    const values = {
      downstream: deviceName(pair.downstream),
      upstream: deviceName(pair.upstream),
      ratio: String(Math.round(result.overloadRatio * 100) / 100),
    }
    const details = i18n.t('validation.primitives.overcurrentSelectivity.overload', {
      ...values,
      defaultValue: `The upstream rating is only ${values.ratio} times the downstream rating, so an overload can trip both.`,
    })
    issues.push({
      id: `${ruleId}:board:${scope.id}:${pair.downstream.id}`,
      ruleId,
      severity: 'info',
      jurisdiction,
      rulesetVersion,
      scope,
      offenders: [pair.downstream, pair.upstream].map(({ id, offenderKind }) => ({
        kind: offenderKind,
        id,
        viewHint: 'eendraad' as const,
      })),
      message: i18n.t('validation.primitives.overcurrentSelectivity.message', {
        ...values,
        defaultValue: `${values.downstream} is not selective with upstream ${values.upstream}`,
      }),
      details,
      remediation: i18n.t(`validation.rules.${ruleId}.remediation`, {
        defaultValue: 'Raise the upstream rating or choose a faster downstream device.',
      }),
      citations: [],
      tags: ['protection', 'overcurrent', 'selectivity'],
    })
  }
  return issues
}

registerPrimitive('overcurrentSelectivity', overcurrentSelectivity)
