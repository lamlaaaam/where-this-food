import { CONFIG } from '../config'
import type { RoundScore } from '../types'

export interface GameStats {
  gamesPlayed: number
  currentStreak: number
  maxStreak: number
  bestScore: number
  totalScore: number
  gameTotals: number[]
  lastCompletedDate: string | null
}

const STATS_KEY = 'wtf-stats-v1'
const PLAYED_KEY = 'wtf-played-v1'
const ATTEMPT_KEY = 'wtf-attempts-v1'
const SUMMARY_KEY = 'wtf-summary-v1'

function emptyStats(): GameStats {
  return {
    gamesPlayed: 0,
    currentStreak: 0,
    maxStreak: 0,
    bestScore: 0,
    totalScore: 0,
    gameTotals: [],
    lastCompletedDate: null,
  }
}

function numberOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function numericArray(value: unknown): number[] {
  return Array.isArray(value) ? value.filter((n): n is number => typeof n === 'number') : []
}

function dayDiff(a: string, b: string): number {
  const aa = Date.parse(`${a}T00:00:00Z`)
  const bb = Date.parse(`${b}T00:00:00Z`)
  if (Number.isNaN(aa) || Number.isNaN(bb)) return Number.NaN
  return Math.round((bb - aa) / 86_400_000)
}

export function loadStats(): GameStats {
  try {
    const raw = localStorage.getItem(STATS_KEY)
    if (!raw) return emptyStats()
    const parsed = JSON.parse(raw) as Partial<GameStats>
    return {
      gamesPlayed: numberOr(parsed.gamesPlayed, 0),
      currentStreak: numberOr(parsed.currentStreak, 0),
      maxStreak: numberOr(parsed.maxStreak, 0),
      bestScore: numberOr(parsed.bestScore, 0),
      totalScore: numberOr(parsed.totalScore, 0),
      gameTotals: numericArray(parsed.gameTotals),
      lastCompletedDate:
        typeof parsed.lastCompletedDate === 'string' ? parsed.lastCompletedDate : null,
    }
  } catch {
    return emptyStats()
  }
}

function saveStats(stats: GameStats): void {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(stats))
  } catch {
    // ignore storage failures
  }
}

function readDates(key: string): string[] {
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((d): d is string => typeof d === 'string')
      : []
  } catch {
    return []
  }
}

function addDate(key: string, date: string): void {
  try {
    const dates = readDates(key)
    if (!dates.includes(date)) dates.push(date)
    dates.sort()
    while (dates.length > 120) dates.shift()
    localStorage.setItem(key, JSON.stringify(dates))
  } catch {
    // ignore storage failures
  }
}

export function hasPlayedDate(date: string): boolean {
  return readDates(PLAYED_KEY).includes(date)
}

/** A day is attempted as soon as a run starts, even if it is never finished. */
export function hasAttemptedDate(date: string): boolean {
  return hasPlayedDate(date) || readDates(ATTEMPT_KEY).includes(date)
}

export function markAttemptedDate(date: string): void {
  addDate(ATTEMPT_KEY, date)
}

function markPlayedDate(date: string): void {
  addDate(PLAYED_KEY, date)
}

export function recordGame(date: string, totalScore: number): GameStats {
  const stats = loadStats()
  if (hasPlayedDate(date)) return stats

  stats.gamesPlayed += 1
  stats.totalScore += totalScore
  stats.bestScore = Math.max(stats.bestScore, totalScore)
  stats.gameTotals.push(totalScore)

  if (stats.lastCompletedDate) {
    const diff = dayDiff(stats.lastCompletedDate, date)
    stats.currentStreak =
      diff === 1 ? stats.currentStreak + 1 : diff === 0 ? stats.currentStreak : 1
  } else {
    stats.currentStreak = 1
  }
  stats.maxStreak = Math.max(stats.maxStreak, stats.currentStreak)
  stats.lastCompletedDate = date

  markPlayedDate(date)
  saveStats(stats)
  return stats
}

export interface SavedAnswer {
  placeName: string
  location: google.maps.LatLngLiteral
}

export interface SavedSummary {
  date: string
  totalScore: number
  rounds: RoundScore[]
  complete: boolean
  answers: SavedAnswer[]
}

function isRoundScore(value: unknown): value is RoundScore {
  if (!value || typeof value !== 'object') return false
  const round = value as Partial<RoundScore>
  return (
    typeof round.round === 'number' &&
    typeof round.score === 'number' &&
    typeof round.placeName === 'string' &&
    typeof round.hintsUsed === 'number' &&
    typeof round.location === 'object' &&
    round.location !== null &&
    typeof round.location.lat === 'number' &&
    typeof round.location.lng === 'number'
  )
}

function isSavedAnswer(value: unknown): value is SavedAnswer {
  if (!value || typeof value !== 'object') return false
  const answer = value as Partial<SavedAnswer>
  return (
    typeof answer.placeName === 'string' &&
    typeof answer.location === 'object' &&
    answer.location !== null &&
    typeof answer.location.lat === 'number' &&
    typeof answer.location.lng === 'number'
  )
}

function answersFromRounds(rounds: RoundScore[]): SavedAnswer[] {
  return rounds.map((round) => ({
    placeName: round.placeName,
    location: { ...round.location },
  }))
}

/** The run kept for today's final-score page, complete or abandoned. */
export function loadSummary(date: string): SavedSummary | null {
  try {
    const raw = localStorage.getItem(SUMMARY_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<SavedSummary>
    if (parsed.date !== date) return null
    if (typeof parsed.totalScore !== 'number' || !Array.isArray(parsed.rounds)) {
      return null
    }
    const rounds = parsed.rounds.filter(isRoundScore)
    const answers = Array.isArray(parsed.answers)
      ? parsed.answers.filter(isSavedAnswer)
      : answersFromRounds(rounds)
    // Summaries saved before incomplete-attempt support have no flag; a full
    // set of rounds means that run was completed.
    const complete =
      parsed.complete === true ||
      (parsed.complete === undefined && rounds.length === CONFIG.totalRounds)
    if (complete) {
      if (rounds.length !== CONFIG.totalRounds) return null
      return {
        date,
        totalScore: parsed.totalScore,
        rounds,
        complete: true,
        answers: answers.length === CONFIG.totalRounds ? answers : answersFromRounds(rounds),
      }
    }
    if (answers.length !== CONFIG.totalRounds) return null
    return { date, totalScore: parsed.totalScore, rounds, complete: false, answers }
  } catch {
    return null
  }
}

export function saveSummary(summary: SavedSummary): void {
  try {
    localStorage.setItem(SUMMARY_KEY, JSON.stringify(summary))
  } catch {
    // ignore storage failures
  }
}

export function averageScore(stats: GameStats): number {
  if (stats.gamesPlayed === 0) return 0
  return Math.round(stats.totalScore / stats.gamesPlayed)
}

export function gameTotalDistribution(stats: GameStats): { label: string; count: number }[] {
  const max = CONFIG.totalRounds * CONFIG.maxRoundScore
  const buckets = [
    { label: '0-99', min: 0, max: 99 },
    { label: '100-199', min: 100, max: 199 },
    { label: '200-299', min: 200, max: 299 },
    { label: '300-399', min: 300, max: 399 },
    { label: '400-449', min: 400, max: 449 },
    { label: `450-${max}`, min: 450, max: max },
  ]
  return buckets.map((b) => ({
    label: b.label,
    count: stats.gameTotals.filter((s) => s >= b.min && s <= b.max).length,
  }))
}
