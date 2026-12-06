import { HINT_COSTS, HINT_LABELS, HINT_ORDER, type HintId } from '../config'
import { nearestPoint, type GeoPoint } from '../data/geo'
import { MRT_STATIONS } from '../data/mrt'
import type { Hint, PlaceData } from '../types'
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
  }
}

function photoHint(url: string | undefined, className: string): { content: string } {
  if (!url) return { content: '' }

  return {
    content: `<figure class="hint-photo ${className}"><img src="${escapeHtml(
      url,
    )}" alt="Hint photo" loading="lazy" /></figure>`,
  }
}
