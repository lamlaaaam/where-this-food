import type { ReviewData } from '../types'

export interface StarReview {
  star: number
  review: ReviewData
}

const GENERIC_NAME_WORDS = new Set([
  'a', 'an', 'and', 'at', 'bistro', 'cafe', 'cafeteria', 'canteen', 'center', 'centre',
  'co', 'company', 'cuisine', 'deli', 'diner', 'dining', 'eatery', 'food', 'for', 'in',
  'ltd', 'of', 'on', 'place', 'pte', 'restaurant', 'resto', 'sg', 'shop', 'singapore',
  'stall', 'store', 'the', 'to', 'by',
])

const GENERIC_LOCATION_WORDS = new Set([
  'avenue', 'ave', 'blk', 'block', 'building', 'central', 'close', 'crescent', 'drive',
  'dr', 'east', 'floor', 'jalan', 'lane', 'level', 'lorong', 'mall', 'north', 'plaza',
  'rd', 'road', 'south', 'square', 'st', 'street', 'unit', 'west',
])

function normalize(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Matches the characters that commonly sit between words or between a word and
 * a number in a review, so formatting differences do not defeat redaction.
 */
const SEPARATOR = "[\\s'’\"“”.,!?()\\-]*"

/**
 * Builds a pattern for a leak phrase that tolerates formatting differences. A
 * place called "Hangar66" must also match a review that writes "Hangar 66".
 */
function phrasePattern(phrase: string): string {
  return phrase
    .split(' ')
    .filter(Boolean)
    .map((token) => {
      let pattern = ''
      let previous = ''
      for (const char of token) {
        if (previous && /[0-9]/.test(previous) !== /[0-9]/.test(char)) {
          pattern += SEPARATOR
        }
        pattern += escapeRegExp(char)
        previous = char
      }
      return pattern
    })
    .join(SEPARATOR)
}

function namePhrases(placeName: string): string[] {
  const normalized = normalize(placeName)
  if (!normalized) return []

  const tokens = normalized.split(' ').filter(Boolean)
  const phrases = new Set<string>([normalized])

  const distinctive = tokens.filter((token) => !GENERIC_NAME_WORDS.has(token))
  if (distinctive.length >= 2) {
    const joined = distinctive.join(' ')
    if (joined.length >= 5) phrases.add(joined)
    for (let size = 2; size <= Math.min(3, distinctive.length); size += 1) {
      for (let i = 0; i <= distinctive.length - size; i += 1) {
        const phrase = distinctive.slice(i, i + size).join(' ')
        if (phrase.length >= 5) phrases.add(phrase)
      }
    }
  } else if (distinctive.length === 1 && distinctive[0].length >= 5) {
    phrases.add(distinctive[0])
  }

  return [...phrases]
}

function addressLeakPhrases(address?: string): string[] {
  if (!address) return []
  const phrases = new Set<string>()

  // Build phrases per address component so we only mask multi-word names like
  // "Seletar Aerospace View" or "Aviation Hangar". Single descriptive words
  // such as "aviation" are left visible so they can still work as clues.
  for (const component of address.split(',')) {
    const tokens = normalize(component)
      .split(' ')
      .filter((word) => word.length >= 2 && !/^\d+$/.test(word))

    for (let size = 2; size <= Math.min(4, tokens.length); size += 1) {
      for (let i = 0; i <= tokens.length - size; i += 1) {
        const words = tokens.slice(i, i + size)
        const hasDistinctiveWord = words.some(
          (word) => !GENERIC_NAME_WORDS.has(word) && !GENERIC_LOCATION_WORDS.has(word),
        )
        if (!hasDistinctiveWord) continue

        const phrase = words.join(' ')
        if (phrase.length >= 6) phrases.add(phrase)
      }
    }
  }

  return [...phrases]
}

function leakPhrases(place: { name: string; address?: string }): string[] {
  return [...new Set([...namePhrases(place.name), ...addressLeakPhrases(place.address)])]
}

function isLowSignalReview(text: string): boolean {
  const trimmed = text.trim()
  if (trimmed.length < 24) return true
  const letters = (trimmed.match(/[a-zA-Z]/g) ?? []).length
  if (letters < 12) return true
  const words = normalize(trimmed).split(' ').filter(Boolean)
  return words.length < 4
}

/**
 * Masks phrases that would give the answer away. The replacement is always the
 * same width (`***`) so the redaction does not leak the original word length.
 */
export function redactReviewText(text: string, place: { name: string; address?: string }): string {
  const phrases = leakPhrases(place).sort((a, b) => b.length - a.length)
  let redacted = text
  for (const phrase of phrases) {
    const pattern = phrasePattern(phrase)
    if (!pattern) continue
    redacted = redacted.replace(new RegExp(`\\b(${pattern})\\b`, 'gi'), '***')
  }
  return redacted
}

/**
 * Keep every review so a round can always show five clues. Leaking phrases are
 * masked instead of dropping the review; non-low-signal reviews are preferred,
 * but the rest are used to fill the set when needed. The original order from
 * the puzzle file is kept so every player sees the same reviews.
 */
export function reviewsForDisplay(reviews: ReviewData[], place: { name: string; address?: string }): StarReview[] {
  const prepared = reviews.map((review) => ({
    star: Math.round(review.rating),
    review: { ...review, text: redactReviewText(review.text, place) },
    lowSignal: isLowSignalReview(review.text),
  }))

  const preferred = prepared.filter((item) => !item.lowSignal)
  const pool = preferred.length >= 5 ? preferred : prepared

  return pool.slice(0, 5).map(({ star, review }) => ({ star, review }))
}
