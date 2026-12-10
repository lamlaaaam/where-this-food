import { HINT_COSTS, HINT_LABELS, HINT_ORDER, type HintId } from '../config'
import { haversineMeters, nearestPoint, type GeoPoint } from '../data/geo'
import { MRT_STATIONS } from '../data/mrt'
import type { Hint, PlaceData, ReviewData } from '../types'
import { escapeHtml } from '../ui/utils'

interface NearbyMrt {
  point: GeoPoint
  distanceMeters: number
}

const TYPE_LABELS: Record<string, string> = {
  hawker_centre: 'Hawker centre',
  food_court: 'Food court',
  cafe: 'Café',
  bakery: 'Bakery',
  bar: 'Bar',
  pub: 'Pub',
  dessert_shop: 'Dessert shop',
  ice_cream_shop: 'Ice cream shop',
  coffee_shop: 'Coffee shop',
  sandwich_shop: 'Sandwich shop',
}

function typeLabel(type: string): string {
  if (TYPE_LABELS[type]) return TYPE_LABELS[type]
  if (!type.endsWith('_restaurant')) return ''
  return type
    .slice(0, -'_restaurant'.length)
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (char) => char.toUpperCase())
}

function cuisineHint(types: string[]): { content: string } {
  const label = types.map(typeLabel).find((value) => value.length > 0)
  if (!label) return { content: '' }

  return {
    content: `<p class="hint-big">${escapeHtml(label)}</p><p class="hint-sub">Type of place</p>`,
  }
}

/** Walks are ~80 m/min, so a band is more useful than a fake-precise metre count. */
function walkBand(meters: number): string {
  if (meters < 300) return 'under 4 min walk'
  if (meters < 600) return '4–8 min walk'
  if (meters < 1000) return '8–13 min walk'
  return '13+ min walk'
}

/** Google review-volume bands: a weak clue, so it is priced accordingly. */
function popularityHint(place: PlaceData): { content: string } {
  const total = place.userRatingsTotal
  if (total === undefined) return { content: '' }

  const band =
    total >= 1000
      ? 'A neighbourhood icon — 1,000+ Google reviews'
      : total >= 200
        ? 'Popular — 200+ Google reviews'
        : total >= 50
          ? 'A local favourite — 50+ Google reviews'
          : 'A hidden corner — under 50 Google reviews'

  return {
    content: `<p class="hint-big">${escapeHtml(band)}</p><p class="hint-sub">Google review volume</p>`,
  }
}

/**
 * Food and drink terms worth surfacing from reviews. Matching a known term keeps
 * the hint useful: raw word frequency mostly returns "food", "service", staff
 * names or filler like "super".
 */
const FOOD_TERMS = [
  'bak chor mee', 'bak kut teh', 'banh mi', 'beef noodle', 'biryani', 'briyani',
  'bubble tea', 'carrot cake', 'char kway teow', 'char siew', 'chicken rice',
  'chilli crab', 'chili crab', 'chwee kueh', 'curry rice', 'dim sum', 'fish ball',
  'fish head', 'fried rice', 'green curry', 'hainanese chicken', 'hokkien mee',
  'ice cream', 'kway chap', 'laksa', 'massaman curry', 'mee rebus', 'mee siam',
  'nasi lemak', 'pad thai', 'pepper crab', 'prawn mee', 'prata', 'ramen', 'rendang',
  'siew mai', 'spring roll', 'sushi', 'tempura', 'thosai', 'tom yum', 'wonton',
  'wanton', 'bagel', 'beef', 'beer', 'bibimbap', 'bread', 'bulgogi', 'burger',
  'cake', 'cheese', 'chicken', 'chilli', 'chili', 'cocktail', 'coffee', 'congee',
  'crab', 'croissant', 'curry', 'dessert', 'donburi', 'dosa', 'duck', 'dumpling',
  'egg', 'espresso', 'fish', 'gelato', 'juice', 'kimchi', 'latte', 'matcha',
  'milkshake', 'mushroom', 'mutton', 'noodle', 'noodles', 'oyster', 'pancake',
  'pasta', 'pastry', 'pho', 'pizza', 'pork', 'porridge', 'prawn', 'rice', 'sake',
  'sambal', 'sandwich', 'sashimi', 'satay', 'smoothie', 'soba', 'soju', 'squid',
  'tea', 'tofu', 'udon', 'waffle', 'whiskey', 'wine',
]

/** Splits text into lowercase words so multi-word terms can be matched. */
function reviewWords(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}

/**
 * The most-mentioned dishes, drinks and ingredients in the reviews, ranked by
 * frequency. Deterministic and offline, so a hint never costs an API call.
 */
function reviewKeywords(place: PlaceData): string[] {
  const nameWords = new Set(reviewWords(place.name))
  const terms = FOOD_TERMS.map((term) => ({ term, words: term.split(' ') })).filter(
    ({ words }) => !words.every((word) => nameWords.has(word)),
  )

  const counts = new Map<string, { count: number; first: number }>()
  place.reviews.forEach((review: ReviewData, reviewIndex: number) => {
    const words = reviewWords(review.text)
    terms.forEach(({ term, words: termWords }) => {
      for (let index = 0; index <= words.length - termWords.length; index += 1) {
        const matches = termWords.every(
          (word, offset) => words[index + offset] === word,
        )
        if (!matches) continue
        const entry = counts.get(term)
        if (entry) entry.count += 1
        else counts.set(term, { count: 1, first: reviewIndex * 1000 + index })
      }
    })
  })

  const ranked = [...counts.entries()].sort(
    (a, b) =>
      b[1].count - a[1].count ||
      b[0].length - a[0].length ||
      a[1].first - b[1].first,
  )
  const strong = ranked.filter(([, entry]) => entry.count >= 2)
  const pool = strong.length > 0 ? strong : ranked

  // "Chicken Rice" and "Rice" both matching would fill the hint with the same
  // dish twice, so drop a term when a broader one is already picked.
  const chosen: typeof pool = []
  for (const entry of pool) {
    const [term] = entry
    const overlaps = chosen.some(
      ([picked]) =>
        ` ${picked} `.includes(` ${term} `) || ` ${term} `.includes(` ${picked} `),
    )
    if (overlaps) continue
    chosen.push(entry)
    if (chosen.length === 2) break
  }

  return chosen.map(([term]) => term.replace(/\b\w/g, (char) => char.toUpperCase()))
}

function dishHint(place: PlaceData): { content: string } {
  const keywords = reviewKeywords(place)
  if (keywords.length === 0) return { content: '' }

  return {
    content: `<p class="hint-big">${keywords.map(escapeHtml).join(' · ')}</p><p class="hint-sub">What reviewers mention</p>`,
  }
}

/** Raffles Place, a stand-in for the city centre. */
const CBD = { lat: 1.2839, lng: 103.8514 }

/**
 * How far the place sits from the CBD, to the nearest kilometre. A ring is much
 * looser than a street or MRT station, so it is mid-priced and never gives away
 * the exact answer.
 */
function cbdHint(location: { lat: number; lng: number }): { content: string } {
  const km = haversineMeters(location, CBD) / 1000
  if (!Number.isFinite(km)) return { content: '' }

  const band = km < 1 ? 'Under 1 km' : `About ${Math.max(1, Math.round(km))} km`
  return {
    content: `<p class="hint-big">${escapeHtml(band)} from Raffles Place</p><p class="hint-sub">Distance to the city centre</p>`,
  }
}

/** Street or road from the address, with the block/house number removed. */
function streetHint(address: string): { content: string } {
  const withoutCountry = address.replace(/,?\s*Singapore\s*\d{6}\s*$/i, '').trim()
  const firstPart = withoutCountry.split(',')[0]?.trim() ?? ''
  const street = firstPart
    .replace(/^blk\s+\d+[a-z]?\s*/i, '')
    .replace(/^\d+[a-z]?\s+/i, '')
    .trim()

  if (street.length < 3) return { content: '' }

  return {
    content: `<p class="hint-big">${escapeHtml(street)}</p><p class="hint-sub">Its street</p>`,
  }
}

function maskedAnswer(name: string): string {
  const chars = [...name]
  const letterIndices = chars
    .map((char, index) => (/[a-z]/i.test(char) ? index : -1))
    .filter((index) => index >= 0)

  if (letterIndices.length <= 1) return escapeHtml(name)

  // Reveal up to 40% of letters, but always keep at least one letter hidden.
  const revealCount = Math.min(
    letterIndices.length - 1,
    Math.max(3, Math.round(letterIndices.length * 0.4)),
  )

  // Reveal the same evenly spaced letters for everyone, always including the
  // first letter, so the hint is identical no matter who opens the puzzle.
  const revealed = new Set<number>()
  for (let index = 0; index < revealCount; index += 1) {
    revealed.add(letterIndices[Math.floor((index * letterIndices.length) / revealCount)])
  }

  return chars
    .map((char, index) => {
      const shown = !/[a-z]/i.test(char)
        ? char
        : revealed.has(index)
          ? char.toUpperCase()
          : '_'
      const display = shown === ' ' ? '&nbsp;' : escapeHtml(shown)
      return `<span class="flip-letter" style="--i:${index}">${display}</span>`
    })
    .join('')
}

export function buildHints(place: PlaceData): Hint[] {
  const photos = place.photos
  const mrt = nearestPoint(place.location, MRT_STATIONS)

  return HINT_ORDER.map((id) => {
    const { content } = buildHint(id, place, photos, mrt)
    return {
      id,
      label: HINT_LABELS[id],
      unlocked: false,
      available: content.length > 0,
      content,
      cost: HINT_COSTS[id],
    }
  })
}

function buildHint(
  id: HintId,
  place: PlaceData,
  photos: string[],
  mrt: NearbyMrt | null,
): { content: string } {
  switch (id) {
    case 'photo1':
      return photoHint(photos[0], 'photo-one')
    case 'photo2':
      return photoHint(photos[1], 'photo-two')
    case 'photo3':
      return photoHint(photos[2], 'photo-three')
    case 'cuisine':
      return cuisineHint(place.types)
    case 'popularity':
      return popularityHint(place)
    case 'dish':
      return dishHint(place)
    case 'cbd':
      return cbdHint(place.location)
    case 'mrt':
      return mrt
        ? {
            content: `<p class="hint-big">${escapeHtml(mrt.point.name)} MRT</p><p class="hint-sub">${walkBand(
              mrt.distanceMeters,
            )}</p>`,
          }
        : { content: '' }
    case 'maskedAnswer':
      return {
        content: `<p class="hint-big masked-answer">${maskedAnswer(
          place.name,
        )}</p><p class="hint-sub">Some letters revealed</p>`,
      }
    case 'street':
      return streetHint(place.address)
  }
}

function photoHint(url: string | undefined, className: string): { content: string } {
  if (!url) return { content: '' }

  return {
    content: `<figure class="hint-photo ${className}"><img src="${escapeHtml(
      url,
    )}" alt="Hint photo" loading="lazy" decoding="async" /></figure>`,
  }
}
