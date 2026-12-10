import { CONFIG } from '../config'

interface AttemptInput {
  distanceMeters: number
}

export interface AttemptScore {
  distanceMeters: number
  distanceScore: number
  score: number
}

export interface RoundBreakdown {
  best: AttemptScore
  hintPenalty: number
  score: number
}

/**
 * Distance uses a smooth exponential decay, similar to GeoGuessr. A pin within
 * ~100 m is worth almost the full 100 points; 1 km is about 65; 5 km is about 12.
 */
export function scoreAttempt(input: AttemptInput): AttemptScore {
  const distanceMeters = Math.max(0, input.distanceMeters)
  const distanceScore = Math.round(
    CONFIG.maxDistanceScore * Math.exp(-distanceMeters / CONFIG.distanceDecayMeters),
  )

  return {
    distanceMeters,
    distanceScore,
    score: distanceScore,
  }
}

export function computeRoundBreakdown(
  best: AttemptScore | null,
  hintPenalty = 0,
): RoundBreakdown | null {
  if (!best) return null

  // Hints are paid for out of the round score: they subtract from a positive
  // score, but the zero floor means they can never push it below 0.
  const penalty = Math.max(0, hintPenalty)
  return {
    best,
    hintPenalty: penalty,
    score: Math.max(0, Math.min(CONFIG.maxRoundScore, best.score - penalty)),
  }
}
