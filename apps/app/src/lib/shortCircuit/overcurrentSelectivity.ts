import type { CurveType, ProtectionType } from '@/types/schema'
import type { FuseClass, ProtectionTripSettings } from '@/types/protectionCalculation'
import {
  instantaneousNoTripMultiplier,
  instantaneousTripMultiplier,
} from './minimumShortCircuit'

/**
 * Overcurrent selectivity (discrimination) between an upstream and a downstream device. Pure and
 * conservative: whatever the entered data cannot prove stays `unverified`, never a finding.
 */

/**
 * Overload band: the upstream device is selective under overload when Ir_up / Ir_down >= 1.6.
 * Source: Schneider Electric, Electrical Installation Guide and Selectivity, Cascading and
 * Coordination Guide 2025 (distribution circuits).
 */
export const OVERLOAD_SELECTIVITY_RATIO = 1.6

/**
 * Below this ratio overload selectivity fails outright: the downstream breaker is only sure to trip
 * at 1.45 In (conventional tripping current) while the upstream one may already trip above
 * 1.13 In (conventional non-tripping current), IEC 60898-1. Between this and 1.6 it is marginal.
 */
export const OVERLOAD_CONVENTIONAL_RATIO = 1.45 / 1.13

/**
 * gG fuse over gG fuse: total selectivity when In_up / In_down >= 1.6 and both fuses are at least
 * this size. Source: same Schneider guide, fuse-to-fuse rule of thumb (IEC 60269-2).
 */
export const FUSE_TOTAL_SELECTIVITY_MIN_RATING_A = 16

/** Device data the selectivity check reads; trunk devices pass `protectionType` as `type`. */
export interface SelectivityDevice {
  type: ProtectionType
  ratingA?: number
  curve?: CurveType
  tripSettings?: ProtectionTripSettings
  fuseClass?: FuseClass
}

export type ShortCircuitSelectivityStatus = 'total' | 'limited' | 'not-selective' | 'unverified'

export interface SelectivityResult {
  /** Under overload, from Ir_up / Ir_down: below 1.28 not selective, below 1.6 marginal. */
  overload: 'selective' | 'marginal' | 'not-selective'
  overloadRatio: number
  shortCircuit: {
    status: ShortCircuitSelectivityStatus
    /** Selective up to this prospective fault current (A); only with `limited`. */
    limitA?: number
  }
}

export type SelectivityAtFault = 'total' | 'partial' | 'not-selective' | 'unverified'

const isBreaker = (device: SelectivityDevice) => device.type === 'MCB' || device.type === 'RCBO'
const isGg = (device: SelectivityDevice) => device.type === 'FUSE' && (device.fuseClass ?? 'gG') === 'gG'
const positive = (value: number | undefined): value is number => value != null && Number.isFinite(value) && value > 0

function overloadCurrentA(device: SelectivityDevice): number {
  return positive(device.tripSettings?.irA) ? device.tripSettings.irA : device.ratingA!
}

/** Selectivity limit Is of an upstream breaker: the current it is guaranteed not to trip instantly. */
function breakerSelectivityLimitA(device: SelectivityDevice): number | undefined {
  const trip = device.tripSettings
  if (positive(trip?.isdA)) {
    // A delayed short-time stage keeps the breaker closed until the instantaneous pick-up.
    if (positive(trip.tsdS)) return positive(trip.iiA) ? trip.iiA : undefined
    return trip.isdA
  }
  if (positive(trip?.iiA)) return trip.iiA
  const multiplier = instantaneousNoTripMultiplier(device.curve)
  return multiplier == null ? undefined : multiplier * device.ratingA!
}

/** Current from which a downstream breaker is certain to trip instantly. */
function breakerSureTripA(device: SelectivityDevice): number | undefined {
  const trip = device.tripSettings
  if (positive(trip?.iiA)) return trip.iiA
  if (positive(trip?.isdA)) return trip.isdA
  const multiplier = instantaneousTripMultiplier(device.curve)
  return multiplier == null ? undefined : multiplier * device.ratingA!
}

/** Undefined when either rating is missing: the pair cannot be assessed at all. */
export function evaluateOvercurrentSelectivity(
  upstream: SelectivityDevice,
  downstream: SelectivityDevice
): SelectivityResult | undefined {
  if (!positive(upstream.ratingA) || !positive(downstream.ratingA)) return undefined
  const overloadRatio = overloadCurrentA(upstream) / overloadCurrentA(downstream)
  const overload: SelectivityResult['overload'] =
    overloadRatio >= OVERLOAD_SELECTIVITY_RATIO
      ? 'selective'
      : overloadRatio >= OVERLOAD_CONVENTIONAL_RATIO
        ? 'marginal'
        : 'not-selective'
  const unverified: SelectivityResult = { overload, overloadRatio, shortCircuit: { status: 'unverified' } }

  if (isGg(upstream) && isGg(downstream)) {
    const ratio = upstream.ratingA / downstream.ratingA
    if (ratio < OVERLOAD_SELECTIVITY_RATIO) {
      return { overload, overloadRatio, shortCircuit: { status: 'not-selective' } }
    }
    const bothLargeEnough = Math.min(upstream.ratingA, downstream.ratingA) >= FUSE_TOTAL_SELECTIVITY_MIN_RATING_A
    return { overload, overloadRatio, shortCircuit: { status: bothLargeEnough ? 'total' : 'unverified' } }
  }
  // Fuse upstream of a breaker needs manufacturer tables (IEC TR 60269-5).
  if (!isBreaker(upstream)) return unverified

  const limitA = breakerSelectivityLimitA(upstream)
  if (limitA == null) return unverified
  // A fuse downstream has no band check here, so only the upstream limit is reported.
  if (!isBreaker(downstream)) return { overload, overloadRatio, shortCircuit: { status: 'limited', limitA } }

  const sureTripA = breakerSureTripA(downstream)
  if (sureTripA == null) return unverified
  return {
    overload,
    overloadRatio,
    shortCircuit: limitA <= sureTripA ? { status: 'not-selective' } : { status: 'limited', limitA },
  }
}

/** Selectivity at a given maximum prospective fault current (A), for the short-circuit document. */
export function evaluateSelectivityAtFault(result: SelectivityResult, ikMaxA: number): SelectivityAtFault {
  if (result.overload === 'not-selective') return 'not-selective'
  const { status, limitA } = result.shortCircuit
  if (status === 'total') return 'total'
  if (status === 'not-selective') return 'not-selective'
  if (status === 'limited' && limitA != null) return ikMaxA <= limitA ? 'total' : 'partial'
  return 'unverified'
}
