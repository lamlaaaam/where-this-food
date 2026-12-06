export const CONFIG = {
  totalRounds: 5,
  maxRoundScore: 100,
  maxDistanceScore: 100,
  distanceDecayMeters: 2350,
  perfectDistanceMeters: 50,
  singaporeCenter: { lat: 1.3521, lng: 103.8198 },
} as const

export const HINT_LABELS = {
  photo1: 'Photo 1',
  photo2: 'Photo 2',
  photo3: 'Photo 3',
  cuisine: 'Cuisine',
  maskedAnswer: 'Name hint',
  mrt: 'Nearby MRT',
} as const

export type HintId = keyof typeof HINT_LABELS

export const HINT_ORDER: HintId[] = [
  'photo1',
  'photo2',
  'photo3',
  'cuisine',
  'maskedAnswer',
  'mrt',
]

/**
 * Hints are priced by how much they narrow the search. Photos are variable and
 * cheap, cuisine only narrows the category, and the two location clues cost the
 * most. Photo prices keep all-photo hints cheaper than a single MRT reveal.
 */
export const HINT_COSTS: Record<HintId, number> = {
  photo1: 4,
  photo2: 4,
  photo3: 4,
  cuisine: 3,
  maskedAnswer: 14,
  mrt: 20,
}
