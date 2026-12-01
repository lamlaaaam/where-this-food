import { CONFIG } from '../config'
import { formatDistance } from '../data/geo'
import { puzzleNumber } from './date'
import type { RoundScore } from '../types'

function roundEmoji(round: RoundScore): string {
  if (round.skipped) return '⬛'
  if (round.score >= 90) return '🟩'
  if (round.score >= 70) return '🟨'
  if (round.score >= 40) return '🟧'
  return '🟥'
}

export function buildShareText(date: string, totalScore: number, rounds: RoundScore[]): string {
  const maxTotal = CONFIG.totalRounds * CONFIG.maxRoundScore
  const num = puzzleNumber(date)
  const grid = rounds.map(roundEmoji).join('')
  const details = rounds
    .map((r) => {
      if (r.skipped) return `R${r.round}: skip`
      const dist = r.bestDistanceMeters == null ? '?' : formatDistance(r.bestDistanceMeters)
      return `R${r.round}: ${r.score} (${dist})`
    })
    .join(' | ')
  return `Where This Food #${num} ${totalScore}/${maxTotal}\n${grid}\n${details}`
}

export async function copyShareText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // fallback below
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    const ok = document.execCommand('copy')
    ta.remove()
    return ok
  } catch {
    return false
  }
}

export type ShareOutcome = 'shared' | 'copied' | 'cancelled' | 'failed'

/**
 * Uses the native share sheet when the browser offers one (mostly phones),
 * falling back to copying the results to the clipboard.
 */
export async function shareResults(text: string): Promise<ShareOutcome> {
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: 'Where This Food?', text })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled'
      // Anything else (for example a browser without share targets) falls back.
    }
  }
  return (await copyShareText(text)) ? 'copied' : 'failed'
}