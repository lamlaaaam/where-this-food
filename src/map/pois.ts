import { CONFIG } from '../config'
import { formatDistance, haversineMeters, SINGAPORE_BOUNDS_LITERAL } from '../data/geo'
import type { Guess, PlaceData } from '../types'
import { playRisingTone } from '../ui/sound'
import { SINGAPORE_RESTRICTION } from './init'
import { DARK_MAP_STYLE, DIMMED_MAP_STYLE } from './style'

interface MapInteractionCallbacks {
  onGuessChange: (
    guess: Guess | null,
    point?: { x: number; y: number },
  ) => void
}

/** A rectangle in pixels relative to the map's top-left corner. */
interface PixelRect {
  left: number
  top: number
  right: number
  bottom: number
}

const PIN_PATH =
  'M12 1C5.925 1 1 5.925 1 12c0 7.341 8.315 17.106 10.294 19.294a0.955 0.955 0 0 0 1.412 0C14.685 29.106 23 19.341 23 12 23 5.925 18.075 1 12 1Z'

// Reveal framing reserves room for the pin icons, which hang above the
// coordinate they mark, plus the floating distance label.
const REVEAL_PIN_HALF_WIDTH = 18
const REVEAL_PIN_HEIGHT = 50
const REVEAL_LABEL_SPACE = 16
const REVEAL_MAX_ZOOM = 16

interface PinIcon {
  url: string
  /** Rendered height in CSS pixels; the width follows the 24x34 artwork. */
  height: number
}

/**
 * Teardrop map pin drawn as an inline SVG so it stays crisp at any DPR. Safe at
 * module scope: it only touches DOM/SVG, not the Maps API.
 */
function pinIcon(fill: string, ring: string, height: number): PinIcon {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="34" viewBox="0 0 24 34">` +
    `<path d="${PIN_PATH}" fill="${fill}" stroke="${ring}" stroke-width="2"/>` +
    `<circle cx="12" cy="12" r="4.2" fill="${ring}"/></svg>`

  return {
    url: `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`,
    height,
  }
}

const GUESS_ICON = pinIcon('#e8272e', '#fff4ea', 42)
const LOCKED_ICON = pinIcon('#c9181f', '#fff4ea', 36)
const ANSWER_ICON = pinIcon('#22c55e', '#eafff2', 46)

/**
 * A pin drawn as a DOM overlay instead of `google.maps.Marker`, which is
 * deprecated. The interface mirrors the handful of legacy marker calls this
 * map uses, so the rest of the reveal code is unchanged.
 */
interface MapPin {
  setMap(map: google.maps.Map | null): void
  setPosition(position: google.maps.LatLngLiteral): void
  getPosition(): google.maps.LatLng | null
  setIcon(icon: PinIcon): void
  setZIndex(zIndex: number): void
  setTitle(title: string): void
  bounce(): void
  stopBounce(): void
}

interface PinOptions {
  map: google.maps.Map
  position: google.maps.LatLngLiteral
  icon: PinIcon
  zIndex: number
  title: string
}

/** Defined lazily: google.maps.OverlayView only exists after the API loads. */
let PinOverlayClass: (new (options: PinOptions) => MapPin) | null = null

function createMapPin(options: PinOptions): MapPin {
  if (!PinOverlayClass) {
    PinOverlayClass = class PinOverlay extends google.maps.OverlayView implements MapPin {
      private element: HTMLDivElement | null = null
      private image: HTMLImageElement | null = null
      private position: google.maps.LatLng
      private icon: PinIcon
      private zIndex: number
      private title: string
      private bouncing = false

      constructor(pin: PinOptions) {
        super()
        this.position = new google.maps.LatLng(pin.position.lat, pin.position.lng)
        this.icon = pin.icon
        this.zIndex = pin.zIndex
        this.title = pin.title
        super.setMap(pin.map)
      }

      onAdd(): void {
        const element = document.createElement('div')
        element.className = 'map-pin'
        element.style.zIndex = String(this.zIndex)
        element.title = this.title
        element.setAttribute('aria-hidden', 'true')

        const image = document.createElement('img')
        image.alt = ''
        image.draggable = false
        element.appendChild(image)

        this.element = element
        this.image = image
        this.paint()
        if (this.bouncing) element.classList.add('is-bouncing')

        // The overlay pane sits above the tiles and does not receive DOM
        // events, so a pin never blocks a new guess.
        this.getPanes()?.overlayLayer?.appendChild(element)
        this.draw()
      }

      draw(): void {
        const element = this.element
        const projection = this.getProjection()
        if (!element || !projection) return
        const point = projection.fromLatLngToDivPixel(this.position)
        if (!point) return
        element.style.left = `${point.x}px`
        element.style.top = `${point.y}px`
      }

      onRemove(): void {
        this.element?.remove()
        this.element = null
        this.image = null
      }

      setPosition(position: google.maps.LatLngLiteral): void {
        this.position = new google.maps.LatLng(position.lat, position.lng)
        this.draw()
      }

      getPosition(): google.maps.LatLng | null {
        return this.position
      }

      setIcon(icon: PinIcon): void {
        this.icon = icon
        this.paint()
      }

      setZIndex(zIndex: number): void {
        this.zIndex = zIndex
        if (this.element) this.element.style.zIndex = String(zIndex)
      }

      setTitle(title: string): void {
        this.title = title
        if (this.element) this.element.title = title
      }

      bounce(): void {
        // The element only exists after the map's next draw, which can be later
        // than the bounce request; onAdd applies the pending flag.
        this.bouncing = true
        const element = this.element
        if (!element) return
        element.classList.remove('is-bouncing')
        void element.offsetWidth
        element.classList.add('is-bouncing')
      }

      stopBounce(): void {
        this.bouncing = false
        this.element?.classList.remove('is-bouncing')
      }

      private paint(): void {
        const image = this.image
        if (!image) return
        image.src = this.icon.url
        image.style.width = `${Math.round((this.icon.height * 24) / 34)}px`
        image.style.height = `${this.icon.height}px`
      }
    }
  }
  return new PinOverlayClass(options)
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
  private guessMarker: MapPin | null = null
  private lockedMarker: MapPin | null = null
  private answerMarker: MapPin | null = null
  private answerLine: google.maps.Polyline | null = null
  private distanceLabel: google.maps.OverlayView | null = null
  private revealFrame = 0
  private bounceTimer = 0
  private enabled = false
  private keyboardCursor: { lat: number; lng: number } | null = null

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
    this.guessMarker?.stopBounce()
    this.guessMarker?.setMap(null)
    this.guessMarker = null
    this.currentGuess = null
    this.callbacks.onGuessChange(null)
  }

  resetForRound(): void {
    this.keyboardCursor = null
    this.clearCurrentGuess()
    this.lockedMarker?.setMap(null)
    this.lockedMarker = null
    this.clearReveal()
    this.map.setCenter(CONFIG.singaporeCenter)
    this.map.setZoom(11.2)
    // Reveal framing lifts the restriction so it can zoom out to fit distant
    // pins; put it back once the next round starts.
    this.map.setOptions({ restriction: SINGAPORE_RESTRICTION })
  }

  revealAnswer(place: PlaceData): void {
    this.clearReveal()
    this.map.setOptions({ styles: DIMMED_MAP_STYLE })

    const answerPosition = new google.maps.LatLng(place.location.lat, place.location.lng)
    const lockedPosition = this.lockedMarker?.getPosition() ?? null

    this.answerMarker = createMapPin({
      map: this.map,
      position: place.location,
      title: place.name,
      zIndex: 20,
      icon: ANSWER_ICON,
    })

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
    }

    // The result card is measured in showResult(), then frameReveal() fits
    // both pins into the map area the card does not cover. Framing is delayed
    // so the card's final layout is known.
  }

  /**
   * Fits the guess and answer pins into the part of the map that the result
   * card does not cover. `fitBounds()` only frames the coordinates, so a pin
   * whose tip lands on the edge still hangs its icon outside the map, and its
   * padding is unreliable on short maps. Projecting the pins and choosing the
   * zoom ourselves keeps the whole pin, plus the distance label, in view.
   */
  frameReveal(blocked: DOMRect | null): void {
    const answer = this.answerMarker?.getPosition()
    if (!answer) return
    const points: google.maps.LatLng[] = [answer]
    const locked = this.lockedMarker?.getPosition()
    if (locked) points.push(locked)

    const mapRect = this.map.getDiv().getBoundingClientRect()
    if (mapRect.width < 2 || mapRect.height < 2) return

    this.fitReveal(points, mapRect, this.revealViewport(mapRect, blocked))

    // Zoom snapping, the strict Singapore restriction and late layout changes
    // (the result card opening, mobile browser chrome collapsing) can all move
    // the pins after the first fit. Re-measure once the map has settled and
    // nudge the pins back into the free slab.
    const settle = (): void => {
      if (!this.answerMarker) return
      const rect = this.map.getDiv().getBoundingClientRect()
      if (rect.width < 2 || rect.height < 2) return
      this.alignReveal(points, rect, this.revealViewport(rect, blocked))
    }
    window.requestAnimationFrame(settle)
    window.setTimeout(settle, 360)
  }

  /**
   * Largest part of the map left visible by the result card. The card is
   * always docked to one edge, so cutting it away on that edge keeps far more
   * map usable than shrinking every side evenly.
   */
  private revealViewport(mapRect: DOMRect, blocked: DOMRect | null): PixelRect {
    const full: PixelRect = {
      left: 0,
      top: 0,
      right: mapRect.width,
      bottom: mapRect.height,
    }
    if (!blocked) return full

    const left = Math.max(blocked.left, mapRect.left) - mapRect.left
    const top = Math.max(blocked.top, mapRect.top) - mapRect.top
    const right = Math.min(blocked.right, mapRect.right) - mapRect.left
    const bottom = Math.min(blocked.bottom, mapRect.bottom) - mapRect.top
    if (right <= left || bottom <= top) return full

    const gap = 16
    const candidates: PixelRect[] = [
      { left: 0, top: 0, right: mapRect.width, bottom: top - gap },
      { left: 0, top: bottom + gap, right: mapRect.width, bottom: mapRect.height },
      { left: 0, top: 0, right: left - gap, bottom: mapRect.height },
      { left: right + gap, top: 0, right: mapRect.width, bottom: mapRect.height },
    ]

    let best = full
    let bestArea = 0
    for (const candidate of candidates) {
      const width = candidate.right - candidate.left
      const height = candidate.bottom - candidate.top
      if (width < 2 || height < 2) continue
      const area = width * height
      if (area > bestArea) {
        best = candidate
        bestArea = area
      }
    }
    return bestArea > 0 ? best : full
  }

  /**
   * Picks the zoom and centre that place both pin tips inside `view`, leaving
   * room for the pin bodies above them and the distance label. The zoom is
   * floored because the map snaps to whole levels: rounding up could push a
   * pin past the reserved edge.
   */
  private fitReveal(
    points: google.maps.LatLng[],
    mapRect: DOMRect,
    view: PixelRect,
  ): void {
    const projection = this.map.getProjection()
    const mapBounds = this.map.getBounds()
    const zoom = this.map.getZoom()
    if (!projection || !mapBounds || typeof zoom !== 'number') return

    // Calibrate world units per pixel from the current viewport so the maths
    // does not depend on how the projection normalises its points.
    const northEast = projection.fromLatLngToPoint(mapBounds.getNorthEast())
    const southWest = projection.fromLatLngToPoint(mapBounds.getSouthWest())
    if (!northEast || !southWest) return
    const unitsPerPxX = (northEast.x - southWest.x) / mapRect.width
    const unitsPerPxY = (southWest.y - northEast.y) / mapRect.height
    if (!(unitsPerPxX > 0) || !(unitsPerPxY > 0)) return

    const area = this.revealArea(view)
    if (!area) return

    const projected = points
      .map((point) => projection.fromLatLngToPoint(point))
      .filter((point): point is google.maps.Point => point != null)
    if (projected.length === 0) return

    const xs = projected.map((point) => point.x)
    const ys = projected.map((point) => point.y)
    const minX = Math.min(...xs)
    const maxX = Math.max(...xs)
    const minY = Math.min(...ys)
    const maxY = Math.max(...ys)

    const spanPxX = (maxX - minX) / unitsPerPxX
    const spanPxY = (maxY - minY) / unitsPerPxY
    const scaleX = spanPxX > 0.5 ? (area.right - area.left) / spanPxX : Infinity
    const scaleY = spanPxY > 0.5 ? (area.bottom - area.top) / spanPxY : Infinity
    const scale = Math.min(scaleX, scaleY)
    const targetZoom = Number.isFinite(scale)
      ? Math.min(REVEAL_MAX_ZOOM, Math.max(0, Math.floor(zoom + Math.log2(scale))))
      : REVEAL_MAX_ZOOM

    // Convert the desired on-screen position of the pins' centre back to a
    // lat/lng centre at the new zoom.
    const zoomDelta = targetZoom - zoom
    const nextUnitsPerPxX = unitsPerPxX / 2 ** zoomDelta
    const nextUnitsPerPxY = unitsPerPxY / 2 ** zoomDelta
    const nextCenterX =
      (minX + maxX) / 2 -
      (((area.left + area.right) / 2) - mapRect.width / 2) * nextUnitsPerPxX
    const nextCenterY =
      (minY + maxY) / 2 -
      (((area.top + area.bottom) / 2) - mapRect.height / 2) * nextUnitsPerPxY
    const center = projection.fromPointToLatLng(
      new google.maps.Point(nextCenterX, nextCenterY),
    )
    if (!center) return

    // Zoom out before centring. With strict Singapore bounds the map clamps
    // the centre while it is still at the old zoom; setting the centre first
    // can then block the zoom-out and leave the pins at the wrong scale.
    // Wide, short viewports also cannot zoom out far enough while the
    // restriction is on, so lift it for the reveal.
    this.map.setOptions({ restriction: null })
    this.map.setZoom(targetZoom)
    this.map.setCenter(center)
    if (this.map.getZoom() !== targetZoom) {
      // The zoom-out was blocked while the old centre sat near an edge. Now
      // that the centre has moved, try the target zoom once more.
      this.map.setCenter(center)
      this.map.setZoom(targetZoom)
    }
  }

  /**
   * Screen-space rectangle the pins must fit into: `view` minus room for the
   * pin icons above their tips and the distance label.
   */
  private revealArea(view: PixelRect): PixelRect | null {
    const left = view.left + REVEAL_PIN_HALF_WIDTH
    const right = view.right - REVEAL_PIN_HALF_WIDTH
    const top = view.top + REVEAL_PIN_HEIGHT + REVEAL_LABEL_SPACE
    const bottom = view.bottom - REVEAL_PIN_HEIGHT
    if (right - left < 8 || bottom - top < 8) return null
    return { left, top, right, bottom }
  }

  /**
   * Nudges the map centre so the pins sit in the middle of `view`. Panning
   * instead of refitting keeps the zoom the first pass chose, and corrects
   * whatever the map restriction or a late layout shift moved.
   */
  private alignReveal(
    points: google.maps.LatLng[],
    mapRect: DOMRect,
    view: PixelRect,
  ): void {
    const pixels = this.revealPixels(points, mapRect)
    const projection = this.map.getProjection()
    const mapBounds = this.map.getBounds()
    const center = this.map.getCenter()
    if (!pixels || !projection || !mapBounds || !center) return

    const area = this.revealArea(view)
    if (!area) return

    const northEast = projection.fromLatLngToPoint(mapBounds.getNorthEast())
    const southWest = projection.fromLatLngToPoint(mapBounds.getSouthWest())
    const centerPoint = projection.fromLatLngToPoint(center)
    if (!northEast || !southWest || !centerPoint) return
    const unitsPerPxX = (northEast.x - southWest.x) / mapRect.width
    const unitsPerPxY = (southWest.y - northEast.y) / mapRect.height
    if (!(unitsPerPxX > 0) || !(unitsPerPxY > 0)) return

    const dx =
      ((pixels.left + pixels.right) / 2 - (area.left + area.right) / 2) *
      unitsPerPxX
    const dy =
      ((pixels.top + pixels.bottom) / 2 - (area.top + area.bottom) / 2) *
      unitsPerPxY
    // Sub-pixel corrections would just be rounded away by the map.
    if (Math.abs(dx) < unitsPerPxX && Math.abs(dy) < unitsPerPxY) return

    const next = projection.fromPointToLatLng(
      new google.maps.Point(centerPoint.x + dx, centerPoint.y + dy),
    )
    if (next) this.map.setCenter(next)
  }

  /** Current on-screen pixels of the points, relative to the map's corner. */
  private revealPixels(
    points: google.maps.LatLng[],
    mapRect: DOMRect,
  ): PixelRect | null {
    const projection = this.map.getProjection()
    const mapBounds = this.map.getBounds()
    if (!projection || !mapBounds) return null
    const northEast = projection.fromLatLngToPoint(mapBounds.getNorthEast())
    const southWest = projection.fromLatLngToPoint(mapBounds.getSouthWest())
    if (!northEast || !southWest) return null
    const spanX = northEast.x - southWest.x
    const spanY = southWest.y - northEast.y
    if (!(spanX > 0) || !(spanY > 0)) return null

    let left = Infinity
    let right = -Infinity
    let top = Infinity
    let bottom = -Infinity
    for (const point of points) {
      const projected = projection.fromLatLngToPoint(point)
      if (!projected) return null
      const x = ((projected.x - southWest.x) / spanX) * mapRect.width
      const y = ((projected.y - northEast.y) / spanY) * mapRect.height
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
    return { left, top, right, bottom }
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
    this.map.setOptions({ styles: DARK_MAP_STYLE })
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
    this.keyboardCursor = { ...guess.location }

    if (!this.guessMarker) {
      this.guessMarker = createMapPin({
        map: this.map,
        position: guess.location,
        title: 'Your pin',
        zIndex: 15,
        icon: GUESS_ICON,
      })
    }
    this.guessMarker.setPosition(guess.location)
    if (this.bounceTimer) window.clearTimeout(this.bounceTimer)
    this.guessMarker.bounce()
    this.bounceTimer = window.setTimeout(() => {
      this.guessMarker?.stopBounce()
      this.bounceTimer = 0
    }, 650)
    this.callbacks.onGuessChange(guess, point)
  }

  /**
   * Moves the guess by one keyboard step. The first move creates the pin
   * through setGuess (bounce + onGuessChange, enabling Confirm); later moves
   * only reposition the marker silently, so holding an arrow key down does
   * not retrigger the pin sound or callback on every repeat.
   */
  moveKeyboardGuess(dx: -1 | 0 | 1, dy: -1 | 0 | 1, fine: boolean): void {
    if (!this.enabled) return

    const start = this.currentGuess?.location ?? this.keyboardCursor ?? CONFIG.singaporeCenter
    const latRad = (start.lat * Math.PI) / 180
    const stepPx = fine ? 6 : 24
    const zoom = this.map.getZoom() ?? 11
    const metersPerPixel = (156543.03392 * Math.cos(latRad)) / Math.pow(2, zoom)
    const dLat = (-dy * stepPx * metersPerPixel) / 111320
    const cosLat = Math.max(0.01, Math.abs(Math.cos(latRad)))
    const dLng = (dx * stepPx * metersPerPixel) / (111320 * cosLat)

    const location = {
      lat: Math.min(
        SINGAPORE_BOUNDS_LITERAL.north,
        Math.max(SINGAPORE_BOUNDS_LITERAL.south, start.lat + dLat),
      ),
      lng: Math.min(
        SINGAPORE_BOUNDS_LITERAL.east,
        Math.max(SINGAPORE_BOUNDS_LITERAL.west, start.lng + dLng),
      ),
    }
    this.keyboardCursor = { ...location }

    if (!this.currentGuess || !this.guessMarker) {
      this.setGuess({ location })
    } else {
      this.currentGuess = { location }
      this.guessMarker.setPosition(location)
    }
  }

  /** Keeps the current pin on the map as the permanent, locked-in guess. */
  commitGuess(): void {
    if (!this.currentGuess || !this.guessMarker) return

    if (this.bounceTimer) {
      window.clearTimeout(this.bounceTimer)
      this.bounceTimer = 0
    }
    this.guessMarker.stopBounce()
    this.guessMarker.setMap(this.map)
    this.guessMarker.setTitle('Your pin')
    this.guessMarker.setIcon(LOCKED_ICON)
    this.guessMarker.setZIndex(10)
    this.lockedMarker = this.guessMarker

    this.guessMarker = null
    this.currentGuess = null
    this.callbacks.onGuessChange(null)
  }
}
