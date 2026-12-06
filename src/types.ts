import type { HintId } from './config'

export interface ReviewData {
  author: string
  rating: number
  text: string
  relativeTime: string
}

export interface PlaceData {
  placeId: string
  name: string
  address: string
  location: google.maps.LatLngLiteral
  rating?: number
  userRatingsTotal?: number
  countryCode?: string
  types: string[]
  photos: string[]
  reviews: ReviewData[]
}

export interface DailyPuzzle {
  date: string
  places: PlaceData[]
  source?: 'daily' | 'default'
  seed?: string
}

export interface Guess {
  location: google.maps.LatLngLiteral
}

export interface Hint {
  id: HintId
  label: string
  unlocked: boolean
  available: boolean
  content: string
  /** Points deducted from the round score when revealed. */
  cost: number
}

export interface RoundScore {
  round: number
  score: number
  placeName: string
  skipped?: boolean
  /** True when the round was never played because the attempt was abandoned. */
  notPlayed?: boolean
  hintsUsed: number
  bestDistanceMeters: number | null
  location: google.maps.LatLngLiteral
}
