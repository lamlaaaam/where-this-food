import { HINT_LABELS, HINT_ORDER, type HintId } from '../config'
import { formatDistance, haversineMeters, type GeoPoint } from '../data/geo'
import { MRT_STATIONS } from '../data/mrt'
import type { Hint, PlaceData } from '../types'
import { escapeHtml } from '../ui/utils'

interface NearbyMrt {
  point: GeoPoint
  distanceMeters: number
}

function shuffle<T>(items: readonly T[]): T[] {
  const result = [...items]
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1))
    ;[result[index], result[swapIndex]] = [result[swapIndex], result[index]]
  }
  return result
}

function pickNearbyMrt(location: { lat: number; lng: number }): NearbyMrt | null {
  let closest: NearbyMrt | null = null

  for (const point of MRT_STATIONS) {
    const distanceMeters = haversineMeters(location, point)
    if (!closest || distanceMeters < closest.distanceMeters) {
      closest = { point, distanceMeters }
    }
  }

  return closest
}

function maskedAnswer(name: string): string {
  const chars = [...name]
  const letterIndices = chars
    .map((char, index) => (/[a-z]/i.test(char) ? index : -1))
    .filter((index) => index >= 0)

  if (letterIndices.length === 0) return name

  const revealCount = Math.min(
    letterIndices.length,
    Math.max(3, Math.round(letterIndices.length * 0.4)),
  )
  const revealed = new Set(shuffle(letterIndices).slice(0, revealCount))

  return chars
    .map((char, index) => {
      if (!/[a-z]/i.test(char)) return char
      return revealed.has(index) ? char.toUpperCase() : '_'
    })
    .join('')
}

export function buildHints(place: PlaceData): Hint[] {
  const photos = shuffle(place.photos)
  const mrt = pickNearbyMrt(place.location)

  return HINT_ORDER.map((id) => {
    const { content } = buildHint(id, place, photos, mrt)
    return {
      id,
      label: HINT_LABELS[id],
      unlocked: false,
      available: content.length > 0,
      content,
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
    case 'mrt':
      return mrt
        ? {
            content: `<p class="hint-big">${escapeHtml(mrt.point.name)} MRT</p><p class="hint-sub">${formatDistance(
              mrt.distanceMeters,
            )} away</p>`,
          }
        : { content: '' }
    case 'maskedAnswer':
      return {
        content: `<p class="hint-big masked-answer">${escapeHtml(
          maskedAnswer(place.name),
        )}</p><p class="hint-sub">Letters revealed at random</p>`,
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
