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
  popularity: 'Popularity',
  dish: 'What people order',
  cbd: 'Distance from CBD',
  maskedAnswer: 'Name hint',
  street: 'Street name',
  mrt: 'Nearby MRT',
} as const

export type HintId = keyof typeof HINT_LABELS

export const HINT_ORDER: HintId[] = [
  'photo1',
  'photo2',
  'photo3',
  'cuisine',
  'popularity',
  'dish',
  'cbd',
  'maskedAnswer',
  'street',
  'mrt',
]

/**
 * Hints are priced by how much they narrow the search. Photos are visual and
 * cheap, cuisine/popularity only narrow the category, the review dish and the
 * distance-from-CBD ring narrow the area, and the name, street and MRT clues
 * cost the most. Keeping the location clues above the photos is what stops a
 * location clue being the automatic first buy.
 */
export const HINT_COSTS: Record<HintId, number> = {
  photo1: 4,
  photo2: 4,
  photo3: 4,
  cuisine: 3,
  popularity: 2,
  dish: 5,
  cbd: 9,
  maskedAnswer: 14,
  street: 16,
  mrt: 20,
}
