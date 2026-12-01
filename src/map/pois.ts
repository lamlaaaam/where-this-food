import { CONFIG } from '../config'
import { formatDistance, haversineMeters } from '../data/geo'
import type { Guess, PlaceData } from '../types'
import { escapeHtml } from '../ui/utils'
import { playRisingTone } from '../ui/sound'

interface MapInteractionCallbacks {
  onGuessChange: (
    guess: Guess | null,
    point?: { x: number; y: number },
  ) => void
}

const PIN_PATH =
  'M12 1C5.925 1 1 5.925 1 12c0 7.341 8.315 17.106 10.294 19.294a0.955 0.955 0 0 0 1.412 0C14.685 29.106 23 19.341 23 12 23 5.925 18.075 1 12 1Z'

/**
 * Teardrop map pin drawn as an inline SVG so it stays crisp at any DPR. Built on
 * demand: google.maps is only available after the API has loaded.
 */
function pinIcon(fill: string, ring: string, height: number): google.maps.Icon {
  const width = Math.round((height * 24) / 34)
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="34" viewBox="0 0 24 34">` +
    `<path d="${PIN_PATH}" fill="${fill}" stroke="${ring}" stroke-width="2"/>` +
    `<circle cx="12" cy="12" r="4.2" fill="${ring}"/></svg>`

  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    scaledSize: new google.maps.Size(width, height),
    // Anchor the tip of the pin on the chosen coordinate.
    anchor: new google.maps.Point(width / 2, height - 2),
  }
}

function guessIcon(): google.maps.Icon {
  return pinIcon('#e8272e', '#fff4ea', 42)
}

function lockedIcon(): google.maps.Icon {
  return pinIcon('#c9181f', '#fff4ea', 36)
}

function answerIcon(): google.maps.Icon {
  return pinIcon('#22c55e', '#eafff2', 46)
}

/**
 * Small floating pill placed at the midpoint of the guess/answer line. Defined
 * lazily so it is only constructed after google.maps has loaded.
 */
function createDistanceLabel(
  text: string,
  position: google.maps.LatLng,
): google.maps.OverlayView {
  class DistanceLabel extends google.maps.OverlayView {
    private element: HTMLDivElement | null = null

    constructor(
      private readonly labelText: string,
      private readonly labelPosition: google.maps.LatLng,
    ) {
      super()
    }

    onAdd(): void {
      const element = document.createElement('div')
      element.className = 'map-distance-label'
      element.textContent = this.labelText
      this.element = element
      this.getPanes()?.overlayMouseTarget?.appendChild(element)
    }

    draw(): void {
      const element = this.element
      const projection = this.getProjection()
      if (!element || !projection) return

      const point = projection.fromLatLngToDivPixel(this.labelPosition)
      if (!point) return
      element.style.left = `${point.x}px`
      element.style.top = `${point.y}px`
    }

    onRemove(): void {
      this.element?.remove()
      this.element = null
    }
  }

  return new DistanceLabel(text, position)
}

export class MapInteraction {
  private readonly map: google.maps.Map
  private readonly callbacks: MapInteractionCallbacks
  private currentGuess: Guess | null = null
  private guessMarker: google.maps.Marker | null = null
  private lockedMarker: google.maps.Marker | null = null
  private answerMarker: google.maps.Marker | null = null
  private answerInfo: google.maps.InfoWindow | null = null
  private answerLine: google.maps.Polyline | null = null
  private distanceLabel: google.maps.OverlayView | null = null
  private journeyLine: google.maps.Polyline | null = null
  private journey: google.maps.LatLngLiteral[] = []
  private revealFrame = 0
  private bounceTimer = 0
  private enabled = false

  constructor(map: google.maps.Map, callbacks: MapInteractionCallbacks) {
    this.map = map
    this.callbacks = callbacks

    map.addListener('click', (event: google.maps.MapMouseEvent) => {
      void this.handleMapClick(event)
    })
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled
  }

  getGuess(): Guess | null {
    return this.currentGuess
  }

  clearCurrentGuess(): void {
    if (this.bounceTimer) {
      window.clearTimeout(this.bounceTimer)
      this.bounceTimer = 0
    }
    this.guessMarker?.setAnimation(null)
    this.guessMarker?.setMap(null)
    this.guessMarker = null
    this.currentGuess = null
    this.callbacks.onGuessChange(null)
  }

  resetForRound(): void {
    this.clearCurrentGuess()
    this.lockedMarker?.setMap(null)
    this.lockedMarker = null
    this.clearReveal()
    this.map.setCenter(CONFIG.singaporeCenter)
    this.map.setZoom(11.2)
  }

  /** Removes the dotted route drawn between previous answers. */
  clearJourney(): void {
    this.journey = []
    this.journeyLine?.setMap(null)
    this.journeyLine = null
  }

  /** Adds the just-revealed answer to the dotted "journey" trail. */
  addJourneyPoint(point: google.maps.LatLngLiteral): void {
    this.journey.push({ lat: point.lat, lng: point.lng })
    this.renderJourney()
  }

  private renderJourney(): void {
    this.journeyLine?.setMap(null)
    this.journeyLine = null
    if (this.journey.length < 2) return

    this.journeyLine = new google.maps.Polyline({
      map: this.map,
      path: this.journey,
      strokeOpacity: 0,
      strokeWeight: 2,
      zIndex: 1,
      icons: [
        {
          icon: {
            path: google.maps.SymbolPath.CIRCLE,
            scale: 2.5,
            fillColor: '#2dd4bf',
            fillOpacity: 0.8,
            strokeColor: '#0b0f14',
            strokeWeight: 1,
          },
          offset: '0',
          repeat: '18px',
        },
      ],
    })
  }

  revealAnswer(place: PlaceData): void {
    this.clearReveal()

    const answerPosition = new google.maps.LatLng(place.location.lat, place.location.lng)
    const lockedPosition = this.lockedMarker?.getPosition() ?? null

    const answerMarker = new google.maps.Marker({
      map: this.map,
      position: answerPosition,
      title: place.name,
      zIndex: 20,
      icon: answerIcon(),
    })
    this.answerMarker = answerMarker

    const info = new google.maps.InfoWindow({
      content: `<div class="map-info"><strong>${escapeHtml(place.name)}</strong><span>${escapeHtml(
        place.address,
      )}</span></div>`,
      disableAutoPan: true,
    })
    this.answerInfo = info
    const openInfo = (): void => {
      if (this.answerMarker !== answerMarker) return
      info.open({ map: this.map, anchor: answerMarker })
    }

    // GeoGuessr-style dotted line between the locked pin and the answer. The
    // line starts at the player's pin and stretches towards the answer while a
    // rising tone plays; the distance label pops in when it lands.
    if (lockedPosition) {
      const line = new google.maps.Polyline({
        map: this.map,
        path: [lockedPosition, lockedPosition],
        strokeOpacity: 0,
        strokeWeight: 2,
        zIndex: 5,
        icons: [
          {
            icon: {
              path: google.maps.SymbolPath.CIRCLE,
              scale: 3,
              fillColor: '#f8fafc',
              fillOpacity: 1,
              strokeColor: '#0b0f14',
              strokeWeight: 1,
            },
            offset: '0',
            repeat: '14px',
          },
        ],
      })
      this.answerLine = line
      const path = line.getPath()

      const midpoint = new google.maps.LatLng(
        (lockedPosition.lat() + answerPosition.lat()) / 2,
        (lockedPosition.lng() + answerPosition.lng()) / 2,
      )
      const distanceMeters = haversineMeters(
        { lat: lockedPosition.lat(), lng: lockedPosition.lng() },
        place.location,
      )
      const labelText = formatDistance(distanceMeters)

      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      const revealMs = reducedMotion ? 0 : 760
      playRisingTone(revealMs || 240)

      const finish = (): void => {
        if (this.answerLine !== line) return
        this.distanceLabel = createDistanceLabel(labelText, midpoint)
        this.distanceLabel.setMap(this.map)
        openInfo()
      }

      if (revealMs === 0) {
        path.setAt(1, answerPosition)
        finish()
      } else {
        const start = performance.now()
        const step = (now: number): void => {
          const progress = Math.min(1, (now - start) / revealMs)
          const eased = 1 - Math.pow(1 - progress, 3)
          path.setAt(
            1,
            new google.maps.LatLng(
              lockedPosition.lat() + (answerPosition.lat() - lockedPosition.lat()) * eased,
              lockedPosition.lng() + (answerPosition.lng() - lockedPosition.lng()) * eased,
            ),
          )
          if (progress < 1) {
            this.revealFrame = requestAnimationFrame(step)
          } else {
            this.revealFrame = 0
            finish()
          }
        }
        this.revealFrame = requestAnimationFrame(step)
      }
    } else {
      openInfo()
    }

    // Frame the answer together with the locked pin so nothing is hidden. On
    // phones the result card is a bottom sheet, so leave room below the map
    // content for it and keep the line/label in the visible area above.
    const bounds = new google.maps.LatLngBounds()
    bounds.extend(answerPosition)
    if (lockedPosition) bounds.extend(lockedPosition)

    const narrow = window.matchMedia('(max-width: 640px)').matches
    const mapHeight = this.map.getDiv().clientHeight || 0
    this.map.fitBounds(
      bounds,
      narrow
        ? {
            top: 64,
            right: 24,
            bottom: Math.max(120, Math.round(mapHeight * 0.45)),
            left: 24,
          }
        : 70,
    )
    google.maps.event.addListenerOnce(this.map, 'bounds_changed', () => {
      if ((this.map.getZoom() ?? 0) > 16) this.map.setZoom(16)
    })
  }

  /**
   * Nudges the map so the answer pin stays above a panel that covers part of
   * the map, like the result sheet on phones.
   */
  panAnswerIntoView(blocked: DOMRect): void {
    const position = this.answerMarker?.getPosition()
    const projection = this.map.getProjection()
    const center = this.map.getCenter()
    const zoom = this.map.getZoom()
    if (!position || !projection || !center || typeof zoom !== 'number') return

    const mapRect = this.map.getDiv().getBoundingClientRect()
    const overlapTop = Math.max(blocked.top, mapRect.top)
    const overlapBottom = Math.min(blocked.bottom, mapRect.bottom)
    const overlapLeft = Math.max(blocked.left, mapRect.left)
    const overlapRight = Math.min(blocked.right, mapRect.right)
    if (overlapBottom <= overlapTop || overlapRight <= overlapLeft) return

    const scale = 2 ** zoom * 256
    const centerPoint = projection.fromLatLngToPoint(center)
    const answerPoint = projection.fromLatLngToPoint(position)
    if (!centerPoint || !answerPoint) return
    const screenX = mapRect.width / 2 + (answerPoint.x - centerPoint.x) * scale
    const screenY = mapRect.height / 2 + (answerPoint.y - centerPoint.y) * scale

    const margin = 48
    const safeBottom = overlapTop - mapRect.top - margin
    let dy = 0
    if (screenY > safeBottom) dy = screenY - safeBottom

    let dx = 0
    if (overlapRight - overlapLeft > mapRect.width * 0.6) {
      if (screenX < margin) dx = screenX - margin
      else if (screenX > mapRect.width - margin) dx = screenX - (mapRect.width - margin)
    }

    if (dx === 0 && dy === 0) return
    const nextCenter = projection.fromPointToLatLng(
      new google.maps.Point(centerPoint.x + dx / scale, centerPoint.y + dy / scale),
    )
    if (nextCenter) this.map.panTo(nextCenter)
  }

  private clearReveal(): void {
    if (this.revealFrame) {
      cancelAnimationFrame(this.revealFrame)
      this.revealFrame = 0
    }
    this.answerLine?.setMap(null)
    this.answerLine = null
    this.distanceLabel?.setMap(null)
    this.distanceLabel = null
    this.answerMarker?.setMap(null)
    this.answerMarker = null
    this.answerInfo?.close()
    this.answerInfo = null
  }

  private handleMapClick(event: google.maps.MapMouseEvent): void {
    if (!this.enabled) return

    const latLng = event.latLng
    if (!latLng) return

    // A pin can be dropped anywhere; clicking a POI is optional. Stopping the
    // icon event prevents Google's own info window from covering the map.
    const iconEvent = event as google.maps.IconMouseEvent
    if (iconEvent.placeId) iconEvent.stop()

    const domEvent = event.domEvent as MouseEvent | undefined
    const point =
      domEvent && Number.isFinite(domEvent.clientX) && Number.isFinite(domEvent.clientY)
        ? { x: domEvent.clientX, y: domEvent.clientY }
        : undefined
    this.setGuess(
      {
        location: { lat: latLng.lat(), lng: latLng.lng() },
      },
      point,
    )
  }

  private setGuess(guess: Guess, point?: { x: number; y: number }): void {
    this.currentGuess = guess

    if (!this.guessMarker) {
      this.guessMarker = new google.maps.Marker({
        map: this.map,
        zIndex: 15,
        title: 'Your pin',
        icon: guessIcon(),
      })
    }
    this.guessMarker.setPosition(guess.location)
    if (this.bounceTimer) window.clearTimeout(this.bounceTimer)
    this.guessMarker.setAnimation(google.maps.Animation.BOUNCE)
    this.bounceTimer = window.setTimeout(() => {
      this.guessMarker?.setAnimation(null)
      this.bounceTimer = 0
    }, 650)
    this.callbacks.onGuessChange(guess, point)
  }

  /** Keeps the current pin on the map as the permanent, locked-in guess. */
  commitGuess(): void {
    if (!this.currentGuess || !this.guessMarker) return

    if (this.bounceTimer) {
      window.clearTimeout(this.bounceTimer)
      this.bounceTimer = 0
    }
    this.guessMarker.setAnimation(null)
    this.guessMarker.setMap(this.map)
    this.guessMarker.setTitle('Your pin')
    this.guessMarker.setIcon(lockedIcon())
    this.guessMarker.setZIndex(10)
    this.lockedMarker = this.guessMarker

    this.guessMarker = null
    this.currentGuess = null
    this.callbacks.onGuessChange(null)
  }
}
