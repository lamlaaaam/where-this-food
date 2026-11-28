import { CONFIG } from '../config'
import { formatDistance, haversineMeters } from '../data/geo'
import type { Guess, PlaceData } from '../types'
import { escapeHtml } from '../ui/utils'

interface MapInteractionCallbacks {
  onGuessChange: (guess: Guess | null) => void
}

// Built on demand: google.maps is only available after the API has loaded.
function guessIcon(): google.maps.Symbol {
  return {
    path: google.maps.SymbolPath.CIRCLE,
    scale: 10,
    fillColor: '#ff7a1a',
    fillOpacity: 1,
    strokeColor: '#fff4ea',
    strokeWeight: 3,
  }
}

function lockedIcon(): google.maps.Symbol {
  return {
    path: google.maps.SymbolPath.CIRCLE,
    scale: 9,
    fillColor: '#ff7a1a',
    fillOpacity: 0.85,
    strokeColor: '#fff4ea',
    strokeWeight: 2,
  }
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

  revealAnswer(place: PlaceData): void {
    this.clearReveal()

    const answerPosition = new google.maps.LatLng(place.location.lat, place.location.lng)
    const lockedPosition = this.lockedMarker?.getPosition() ?? null

    this.answerMarker = new google.maps.Marker({
      map: this.map,
      position: answerPosition,
      title: place.name,
      zIndex: 20,
      icon: {
        path: google.maps.SymbolPath.CIRCLE,
        scale: 11,
        fillColor: '#22c55e',
        fillOpacity: 1,
        strokeColor: '#eafff2',
        strokeWeight: 3,
      },
    })

    this.answerInfo = new google.maps.InfoWindow({
      content: `<div class="map-info"><strong>${escapeHtml(place.name)}</strong><span>${escapeHtml(
        place.address,
      )}</span></div>`,
      disableAutoPan: true,
    })
    this.answerInfo.open({ map: this.map, anchor: this.answerMarker })

    // GeoGuessr-style dotted line between the locked pin and the answer, with
    // the distance shown at the midpoint so the miss is readable at a glance.
    if (lockedPosition) {
      this.answerLine = new google.maps.Polyline({
        map: this.map,
        path: [lockedPosition, answerPosition],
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

      const midpoint = new google.maps.LatLng(
        (lockedPosition.lat() + answerPosition.lat()) / 2,
        (lockedPosition.lng() + answerPosition.lng()) / 2,
      )
      const distanceMeters = haversineMeters(
        { lat: lockedPosition.lat(), lng: lockedPosition.lng() },
        place.location,
      )
      this.distanceLabel = createDistanceLabel(formatDistance(distanceMeters), midpoint)
      this.distanceLabel.setMap(this.map)
    }

    // Frame the answer together with the locked pin so nothing is hidden. On
    // phones the result card is a bottom sheet, so leave room below the map
    // content for it and keep the line/label in the visible area above.
    const bounds = new google.maps.LatLngBounds()
    bounds.extend(answerPosition)
    if (lockedPosition) bounds.extend(lockedPosition)

    const narrow = window.matchMedia('(max-width: 720px)').matches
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

  private clearReveal(): void {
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

    this.setGuess({
      placeId: iconEvent.placeId ?? '',
      name: 'Dropped pin',
      location: { lat: latLng.lat(), lng: latLng.lng() },
    })
  }

  private setGuess(guess: Guess): void {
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
    this.callbacks.onGuessChange(guess)
  }

  /** Keeps the current pin on the map as the permanent, locked-in guess. */
  commitGuess(): void {
    if (!this.currentGuess) return

    const marker =
      this.guessMarker ??
      new google.maps.Marker({
        map: this.map,
        zIndex: 10,
        icon: lockedIcon(),
      })
    marker.setMap(this.map)
    marker.setTitle('Your pin')
    marker.setIcon(lockedIcon())
    marker.setZIndex(10)
    this.lockedMarker = marker

    this.guessMarker = null
    this.currentGuess = null
    this.callbacks.onGuessChange(null)
  }
}
