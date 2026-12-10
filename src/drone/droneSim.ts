import * as THREE from 'three'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import './droneSim.css'
import { createDrone, DRONE_WINGSPAN } from './drone'
import { DroneFlight, MIN_ALTITUDE, type FlightKeys } from './flight'
import { SurfaceVehicle } from './surface'
import { createDog } from './dog'
import { createBoat } from './boat'
import {
  createBuildingCollider,
  createFeatureCollider,
  createWaterCollider,
  type BuildingCollider,
  type WaterCollider,
} from './collision'
import {
  setDroneHum,
  setSurfaceHum,
  startDroneHum,
  startSurfaceHum,
  stopDroneHum,
  stopSurfaceHum,
} from '../ui/sound'
import { trapTabKey } from '../ui/utils'

export type SimKind = 'drone' | 'dog' | 'boat'

let active: (() => void) | null = null

const ORIGIN = { lat: 1.281, lng: 103.858 }
const M_PER_DEG_LAT = 110540
const M_PER_DEG_LNG = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)
const DRONE_SCREEN_OFFSET = 0.165
const FPV_SCREEN_OFFSET = 0.08
const DRONE_CLEARANCE = 0.2
const DRONE_RADIUS = DRONE_WINGSPAN / 2 + 0.05
const DOG_HEIGHT = 0.6
const MAP_COLLIDER_INTERVAL = 2000
const SHAKE_MS = 340

interface Vehicle {
  readonly position: THREE.Vector3
  readonly velocity: THREE.Vector3
  yaw: number
  readonly speed: number
  readonly altitude: number
  update(dt: number, keys: FlightKeys): void
  reset(): void
}

interface ModeConfig {
  label: string
  controls: string
  readout: string
  hint: string
  yawLabel: string
  touchHint: string
  /** Collision radius in metres, or 0 to skip footprint checks. */
  radius: number
  camera: {
    position: [number, number, number]
    look: [number, number, number]
    fov: number
  }
  chase: { pitch: number; zoom: number }
  fpv: { pitch: number; zoomBoost: number }
}

/** MapLibre's default vertical field of view, in degrees. */
const MAP_FOV = 36.87

/**
 * Places a chase camera behind `look` at the same downward angle as the map's
 * pitch. Matching the map's perspective keeps the model's feet planted on the
 * ground plane instead of floating over nearby roofs when the world rotates.
 */
function pitchedCamera(
  look: [number, number, number],
  distance: number,
  mapPitch: number,
): [number, number, number] {
  const down = THREE.MathUtils.degToRad(90 - mapPitch)
  return [
    look[0],
    look[1] + Math.sin(down) * distance,
    look[2] + Math.cos(down) * distance,
  ]
}

const SURFACE_READOUT = `
  <div><span>SPD</span><strong id="sim-spd">--</strong><em>km/h</em></div>
  <div><span>HDG</span><strong id="sim-hdg">--</strong><em>°</em></div>
`

const MODES: Record<SimKind, ModeConfig> = {
  drone: {
    label: 'Drone',
    controls: `
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> pitch / roll</span>
      <span><kbd>Q</kbd><kbd>E</kbd> yaw</span>
      <span><kbd>Space</kbd><kbd>Shift</kbd> altitude</span>
      <span><kbd>R</kbd> reset</span>
      <span><kbd>C</kbd> camera</span>
    `,
    readout: `
      <div><span>ALT</span><strong id="sim-alt">--</strong><em>m</em></div>
      <div><span>SPD</span><strong id="sim-spd">--</strong><em>km/h</em></div>
    `,
    hint: 'WASD to fly · Space/Shift for altitude · Esc to exit',
    yawLabel: 'Yaw',
    touchHint: 'Left stick to fly · ▲▼ altitude · ◀▶ yaw',
    radius: DRONE_RADIUS,
    camera: { position: [0, 1.62, 9.5], look: [0, 1.24, 0], fov: 45 },
    chase: { pitch: 64, zoom: 16.8 },
    fpv: { pitch: 80, zoomBoost: 0.35 },
  },
  dog: {
    label: 'Dog',
    controls: `
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> move</span>
      <span><kbd>Q</kbd><kbd>E</kbd> turn</span>
      <span><kbd>R</kbd> reset</span>
      <span><kbd>C</kbd> camera</span>
    `,
    readout: SURFACE_READOUT,
    hint: 'WASD to walk · Q/E to turn · Esc to exit',
    yawLabel: 'Turn',
    touchHint: 'Left stick to walk · ◀▶ to turn',
    radius: 0.52,
    camera: {
      position: pitchedCamera([0, 0.8, 0], 4.57, 58),
      look: [0, 0.8, 0],
      fov: MAP_FOV,
    },
    chase: { pitch: 58, zoom: 18.2 },
    fpv: { pitch: 77, zoomBoost: 0.55 },
  },
  boat: {
    label: 'Boat',
    controls: `
      <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> throttle / drift</span>
      <span><kbd>Q</kbd><kbd>E</kbd> steer</span>
      <span><kbd>R</kbd> reset</span>
      <span><kbd>C</kbd> camera</span>
    `,
    readout: SURFACE_READOUT,
    hint: 'WASD to drive · Q/E to steer · Esc to exit',
    yawLabel: 'Steer',
    touchHint: 'Left stick to drive · ◀▶ to steer',
    radius: 2,
    camera: {
      position: pitchedCamera([0, 1.15, 0], 10.76, 62),
      look: [0, 1.15, 0],
      fov: MAP_FOV,
    },
    chase: { pitch: 62, zoom: 17.6 },
    fpv: { pitch: 78, zoomBoost: 0.45 },
  },
}

function overlayHtml(kind: SimKind, mode: ModeConfig): string {
  return `
    <div class="drone-view">
      <div class="drone-map" id="drone-map"></div>
      <canvas class="drone-canvas"></canvas>
      <div class="drone-tint" aria-hidden="true"></div>
      <div class="drone-sun" aria-hidden="true"></div>
      <div class="drone-vignette" aria-hidden="true"></div>
      <div class="drone-reticle" aria-hidden="true"></div>
      <div class="drone-ui">
        <div class="drone-top">
          <div class="drone-title">
            <span class="drone-dot" aria-hidden="true"></span>
            <span>${mode.label}</span>
            <small>Marina Bay · Singapore · © OpenStreetMap / OpenFreeMap</small>
          </div>
          <button class="drone-exit" id="drone-exit" type="button">Exit <kbd>Esc</kbd></button>
        </div>
        <div class="drone-bottom">
          <div class="drone-controls">${mode.controls}</div>
          <div class="drone-readout">${mode.readout}</div>
        </div>
      </div>
      <div class="drone-touch">
        <div class="drone-stick" id="drone-stick" aria-label="Move stick: drag to move">
          <div class="drone-stick-knob" id="drone-stick-knob"></div>
        </div>
        <div class="drone-touch-right">
          <div class="drone-touch-actions">
            <button class="drone-touch-btn is-small" id="drone-touch-camera" type="button" aria-label="Toggle camera">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 8h3l2-2h6l2 2h3v10H4Z"/><circle cx="12" cy="13" r="3.2"/></svg>
            </button>
            <button class="drone-touch-btn is-small" id="drone-touch-reset" type="button" aria-label="Reset vehicle">↺</button>
          </div>
          <div class="drone-touch-cluster">
            <span class="drone-touch-label">${mode.yawLabel}</span>
            <button class="drone-touch-btn" data-touch-key="yawLeft" type="button" aria-label="Yaw left / turn left" aria-pressed="false">◀</button>
            <button class="drone-touch-btn" data-touch-key="yawRight" type="button" aria-label="Yaw right / turn right" aria-pressed="false">▶</button>
          </div>
          ${kind === 'drone' ? `
          <div class="drone-touch-cluster">
            <button class="drone-touch-btn" data-touch-key="up" type="button" aria-label="Ascend" aria-pressed="false">▲</button>
            <span class="drone-touch-label">Alt</span>
            <button class="drone-touch-btn" data-touch-key="down" type="button" aria-label="Descend" aria-pressed="false">▼</button>
          </div>` : ''}
        </div>
      </div>
      <div class="drone-toast" id="drone-toast" role="status"></div>
    </div>
  `
}

function disposeScene(scene: THREE.Scene): void {
  scene.traverse((object) => {
    const mesh = object as THREE.Mesh
    mesh.geometry?.dispose()
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : mesh.material
        ? [mesh.material]
        : []
    for (const material of materials) {
      for (const value of Object.values(
        material as unknown as Record<string, unknown>,
      )) {
        if (value instanceof THREE.Texture) value.dispose()
      }
      material.dispose()
    }
  })
}

function positionToLngLat(x: number, z: number): [number, number] {
  return [ORIGIN.lng + x / M_PER_DEG_LNG, ORIGIN.lat - z / M_PER_DEG_LAT]
}

function createVehicle(kind: SimKind): Vehicle {
  if (kind === 'drone') return new DroneFlight()
  if (kind === 'dog') {
    return new SurfaceVehicle({
      spawn: { x: 150, y: 0, z: 370 },
      maxSpeed: 12,
      acceleration: 34,
      drag: 2.8,
      turnRate: 3.6,
      lateralFactor: 0.55,
    })
  }
  return new SurfaceVehicle({
    spawn: { x: -100, y: 0, z: -260 },
    maxSpeed: 22,
    acceleration: 14,
    drag: 0.64,
    turnRate: 1.3,
    lateralFactor: 0.35,
  })
}

interface VehicleModel {
  group: THREE.Group
  update(dt: number, speed: number): void
}

function createModel(kind: SimKind): VehicleModel {
  if (kind === 'drone') return createDrone()
  if (kind === 'dog') return createDog()
  return createBoat()
}

/** Opens the full-screen simulator for the requested vehicle. */
export function startSim(kind: SimKind, onClose?: () => void): void {
  if (active) {
    onClose?.()
    return
  }

  const mode = MODES[kind]
  const previousFocus = document.activeElement as HTMLElement | null
  const previousOverflow = document.body.style.overflow
  const appElement = document.querySelector<HTMLElement>('.app')
  const overlay = document.createElement('div')
  overlay.className = `drone-sim is-${kind}`
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', `${mode.label} simulator`)
  overlay.innerHTML = overlayHtml(kind, mode)
  document.body.appendChild(overlay)
  appElement?.setAttribute('inert', '')

  const mapElement = overlay.querySelector<HTMLElement>('#drone-map')
  const canvas = overlay.querySelector<HTMLCanvasElement>('.drone-canvas')
  if (!mapElement || !canvas) {
    appElement?.removeAttribute('inert')
    overlay.remove()
    onClose?.()
    return
  }
  document.body.style.overflow = 'hidden'

  const vehicle = createVehicle(kind)
  const keys: FlightKeys = {
    forward: false,
    back: false,
    left: false,
    right: false,
    yawLeft: false,
    yawRight: false,
    up: false,
    down: false,
  }
  const keyMap: Record<string, keyof FlightKeys> = {
    KeyW: 'forward',
    KeyS: 'back',
    KeyA: 'left',
    KeyD: 'right',
    KeyQ: 'yawLeft',
    KeyE: 'yawRight',
  }
  if (kind === 'drone') {
    keyMap.Space = 'up'
    keyMap.ShiftLeft = 'down'
    keyMap.ShiftRight = 'down'
  }

  let cameraMode: 'chase' | 'fpv' = 'chase'
  let closed = false
  let frame = 0
  let mapLoaded = false

  const toastEl = overlay.querySelector<HTMLElement>('#drone-toast')
  const altEl = overlay.querySelector<HTMLElement>('#sim-alt')
  const spdEl = overlay.querySelector<HTMLElement>('#sim-spd')
  const hdgEl = overlay.querySelector<HTMLElement>('#sim-hdg')
  const exitButton = overlay.querySelector<HTMLButtonElement>('#drone-exit')
  exitButton?.focus()
  const viewEl = overlay.querySelector<HTMLElement>('.drone-view')

  let toastTimer: number | null = null
  const toast = (message: string, duration = 2200): void => {
    if (!toastEl) return
    toastEl.textContent = message
    toastEl.classList.add('is-visible')
    if (toastTimer !== null) window.clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => {
      toastEl.classList.remove('is-visible')
    }, duration)
  }

  const toggleCamera = (): void => {
    cameraMode = cameraMode === 'chase' ? 'fpv' : 'chase'
    overlay.classList.toggle('is-fpv', cameraMode === 'fpv')
    toast(cameraMode === 'chase' ? 'Chase camera' : 'First-person camera')
  }

  const resetVehicle = (): void => {
    vehicle.reset()
    toast(`${mode.label} reset`)
  }

  const touchCleanups: Array<() => void> = []

  const onOverlayTouchPointer = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') overlay.classList.add('is-touch')
  }
  overlay.addEventListener('pointerdown', onOverlayTouchPointer)
  touchCleanups.push(() => {
    overlay.removeEventListener('pointerdown', onOverlayTouchPointer)
  })

  const stick = overlay.querySelector<HTMLElement>('#drone-stick')
  const stickKnob = overlay.querySelector<HTMLElement>('#drone-stick-knob')
  const STICK_RADIUS = 38
  const STICK_DEADZONE = 0.25
  let stickPointerId: number | null = null

  const resetStick = (): void => {
    stickPointerId = null
    keys.forward = false
    keys.back = false
    keys.left = false
    keys.right = false
    if (stickKnob) stickKnob.style.transform = 'translate(-50%, -50%)'
    stick?.classList.remove('is-active')
  }

  const updateStick = (event: PointerEvent): void => {
    if (!stick) return
    const rect = stick.getBoundingClientRect()
    let dx = event.clientX - (rect.left + rect.width / 2)
    let dy = event.clientY - (rect.top + rect.height / 2)
    const distance = Math.hypot(dx, dy)
    if (distance > STICK_RADIUS && distance > 0) {
      dx = (dx / distance) * STICK_RADIUS
      dy = (dy / distance) * STICK_RADIUS
    }
    if (stickKnob) {
      stickKnob.style.transform = `translate(-50%, -50%) translate(${dx}px, ${dy}px)`
    }
    const deadzone = STICK_RADIUS * STICK_DEADZONE
    keys.forward = dy < -deadzone
    keys.back = dy > deadzone
    keys.left = dx < -deadzone
    keys.right = dx > deadzone
  }

  const onStickDown = (event: PointerEvent): void => {
    if (stickPointerId !== null) return
    event.preventDefault()
    stickPointerId = event.pointerId
    try {
      stick?.setPointerCapture(event.pointerId)
    } catch {
      // The pointer may already have been released.
    }
    stick?.classList.add('is-active')
    updateStick(event)
  }

  const onStickMove = (event: PointerEvent): void => {
    if (event.pointerId !== stickPointerId) return
    event.preventDefault()
    updateStick(event)
  }

  const onStickEnd = (event: PointerEvent): void => {
    if (event.pointerId !== stickPointerId) return
    resetStick()
  }

  if (stick) {
    stick.addEventListener('pointerdown', onStickDown)
    stick.addEventListener('pointermove', onStickMove)
    stick.addEventListener('pointerup', onStickEnd)
    stick.addEventListener('pointercancel', onStickEnd)
    touchCleanups.push(() => {
      stick.removeEventListener('pointerdown', onStickDown)
      stick.removeEventListener('pointermove', onStickMove)
      stick.removeEventListener('pointerup', onStickEnd)
      stick.removeEventListener('pointercancel', onStickEnd)
      resetStick()
    })
  }

  overlay
    .querySelectorAll<HTMLButtonElement>('[data-touch-key]')
    .forEach((button) => {
      const field = button.dataset.touchKey as keyof FlightKeys | undefined
      if (!field || !(field in keys)) return
      let heldPointerId: number | null = null
      const release = (pointerId?: number): void => {
        if (
          pointerId !== undefined &&
          heldPointerId !== null &&
          pointerId !== heldPointerId
        ) {
          return
        }
        heldPointerId = null
        keys[field] = false
        button.classList.remove('is-held')
        button.setAttribute('aria-pressed', 'false')
      }
      const onDown = (event: PointerEvent): void => {
        if (heldPointerId !== null) return
        event.preventDefault()
        heldPointerId = event.pointerId
        try {
          button.setPointerCapture(event.pointerId)
        } catch {
          // The pointer may already have been released.
        }
        keys[field] = true
        button.classList.add('is-held')
        button.setAttribute('aria-pressed', 'true')
      }
      const onUp = (event: PointerEvent): void => release(event.pointerId)
      const onLeave = (event: PointerEvent): void => release(event.pointerId)
      const onLostCapture = (event: PointerEvent): void =>
        release(event.pointerId)
      const onContextMenu = (event: Event): void => {
        event.preventDefault()
        release()
      }
      button.addEventListener('pointerdown', onDown)
      button.addEventListener('pointerup', onUp)
      button.addEventListener('pointercancel', onUp)
      button.addEventListener('pointerleave', onLeave)
      button.addEventListener('lostpointercapture', onLostCapture)
      button.addEventListener('contextmenu', onContextMenu)
      touchCleanups.push(() => {
        button.removeEventListener('pointerdown', onDown)
        button.removeEventListener('pointerup', onUp)
        button.removeEventListener('pointercancel', onUp)
        button.removeEventListener('pointerleave', onLeave)
        button.removeEventListener('lostpointercapture', onLostCapture)
        button.removeEventListener('contextmenu', onContextMenu)
        release()
      })
    })

  const touchCameraButton =
    overlay.querySelector<HTMLButtonElement>('#drone-touch-camera')
  const touchResetButton =
    overlay.querySelector<HTMLButtonElement>('#drone-touch-reset')
  touchCameraButton?.addEventListener('click', toggleCamera)
  touchResetButton?.addEventListener('click', resetVehicle)
  touchCleanups.push(() => {
    touchCameraButton?.removeEventListener('click', toggleCamera)
    touchResetButton?.removeEventListener('click', resetVehicle)
  })

  let shakeTimer: number | null = null
  const shakeScreen = (): void => {
    if (!viewEl) return
    viewEl.classList.remove('is-shaking')
    // Force a reflow so the animation restarts on rapid impacts.
    void viewEl.offsetWidth
    viewEl.classList.add('is-shaking')
    if (shakeTimer !== null) window.clearTimeout(shakeTimer)
    shakeTimer = window.setTimeout(() => {
      viewEl.classList.remove('is-shaking')
    }, SHAKE_MS)
  }

  let impactCooldown = 0
  const triggerImpact = (force: number): void => {
    if (impactCooldown > 0 || force < 2.5) return
    shakeScreen()
    impactCooldown = 0.3
  }

  let collider: BuildingCollider | null = null
  let bakedWater: WaterCollider | null = null
  let lastColliderBuild = 0
  let colliderBuilt = false
  let buildAnchorX = 0
  let buildAnchorZ = 0
  let buildAnchorAlt = 0
  if (kind !== 'boat') {
    fetch(`${import.meta.env.BASE_URL}drone/singapore.json`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { buildings?: number[][] } | null) => {
        if (closed || !data?.buildings) return
        collider = createBuildingCollider({ buildings: data.buildings })
      })
      .catch(() => {
        // Collision is best-effort; the map still works without it.
      })
  }
  if (kind !== 'drone') {
    fetch(`${import.meta.env.BASE_URL}drone/water.json`)
      .then((response) => (response.ok ? response.json() : null))
      .then((data: number[][] | { water?: number[][] } | null) => {
        if (closed || !data) return
        const water = Array.isArray(data) ? data : data.water
        if (water) bakedWater = createWaterCollider({ water })
      })
      .catch(() => {
        // Collision is best-effort; the map still works without it.
      })
  }

  /** Rebuild collision from the exact building tiles MapLibre is drawing. */
  const rebuildMapCollider = (): void => {
    if (!map || !mapLoaded) return
    try {
      const features = map.querySourceFeatures('openmaptiles', {
        sourceLayer: 'building',
      })
      if (features.length === 0) return
      collider = createFeatureCollider(features, (lng, lat) => [
        (lng - ORIGIN.lng) * M_PER_DEG_LNG,
        -(lat - ORIGIN.lat) * M_PER_DEG_LAT,
      ])
      colliderBuilt = true
      buildAnchorX = vehicle.position.x
      buildAnchorZ = vehicle.position.z
      buildAnchorAlt = vehicle.position.y
      lastColliderBuild = performance.now()
    } catch {
      // The source cache can be mid-update; keep the previous collider.
    }
  }

  let map: maplibregl.Map | null = null
  try {
    map = new maplibregl.Map({
      container: mapElement,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [ORIGIN.lng, ORIGIN.lat],
      zoom: mode.chase.zoom,
      pitch: mode.chase.pitch,
      bearing: 0,
      attributionControl: false,
      interactive: false,
      fadeDuration: 0,
    })
  } catch {
    toast('Map could not start.', 5000)
  }

  if (map) {
    map.on('load', () => {
      if (closed || !map) return
      mapLoaded = true
      const style = map.getStyle()
      for (const layer of style.layers ?? []) {
        if (layer.type === 'symbol') {
          map.setLayoutProperty(layer.id, 'visibility', 'none')
        }
        if (layer.type === 'fill-extrusion') {
          map.setPaintProperty(layer.id, 'fill-extrusion-opacity', 1)
        }
        if (layer.type === 'fill') {
          const paint = (layer.paint ?? {}) as Record<string, unknown>
          if ('fill-pattern' in paint) {
            // Fine sprite patterns alias badly at the steep chase-camera
            // pitch. Swap them for flat colours.
            map.setPaintProperty(layer.id, 'fill-pattern', null)
            map.setPaintProperty(
              layer.id,
              'fill-color',
              layer.id === 'landcover_wetland' ? '#16302c' : '#1b222b',
            )
          }
        }
      }
      if (map.getLayer('background')) {
        map.setPaintProperty('background', 'background-color', '#0b1524')
      }
      rebuildMapCollider()
    })
  }

  const coarse = window.matchMedia('(pointer: coarse)').matches
  const dpr = window.devicePixelRatio || 1
  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: dpr < 2,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(dpr, coarse ? 1.5 : 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(
    mode.camera.fov,
    window.innerWidth / window.innerHeight,
    0.1,
    200,
  )
  const [camX, camY, camZ] = mode.camera.position
  const [lookX, lookY, lookZ] = mode.camera.look
  camera.position.set(camX, camY, camZ)
  camera.lookAt(lookX, lookY, lookZ)

  const model = createModel(kind)
  scene.add(model.group)

  const hemisphere = new THREE.HemisphereLight(0xbfd8ff, 0x1a2230, 1.7)
  const key = new THREE.DirectionalLight(0xffb36b, 3)
  key.position.set(-7, 11, 9)
  const rim = new THREE.DirectionalLight(0x4d7cff, 1.4)
  rim.position.set(8, 4, -7)
  const fill = new THREE.PointLight(0xffe0b0, 14, 26, 2)
  fill.position.set(2.5, 5, 7)
  scene.add(hemisphere, key, rim, fill)

  const startHum = (): void => {
    if (kind === 'drone') startDroneHum()
    else startSurfaceHum(kind)
  }
  const stopHum = (): void => {
    if (kind === 'drone') stopDroneHum()
    else stopSurfaceHum()
  }

  const close = (): void => {
    if (closed) return
    closed = true
    active = null
    cancelAnimationFrame(frame)
    window.removeEventListener('keydown', onKeyDown, true)
    window.removeEventListener('keyup', onKeyUp, true)
    window.removeEventListener('blur', onBlur)
    window.removeEventListener('resize', onResize)
    exitButton?.removeEventListener('click', close)
    for (const cleanup of touchCleanups) cleanup()
    touchCleanups.length = 0
    resetStick()
    document.body.style.overflow = previousOverflow
    if (toastTimer !== null) window.clearTimeout(toastTimer)
    if (shakeTimer !== null) window.clearTimeout(shakeTimer)
    stopHum()
    disposeScene(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    if (map) map.remove()
    appElement?.removeAttribute('inert')
    overlay.remove()
    const focusTarget =
      previousFocus?.isConnected && getComputedStyle(previousFocus).visibility !== 'hidden'
        ? previousFocus
        : document.getElementById('start-game')
    focusTarget?.focus?.()
    onClose?.()
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.metaKey || event.ctrlKey || event.altKey) return
    if (event.code === 'Escape') {
      event.preventDefault()
      event.stopPropagation()
      close()
      return
    }
    if (event.key === 'Tab') {
      trapTabKey(overlay, event)
      return
    }
    if (event.code === 'KeyR') {
      event.preventDefault()
      resetVehicle()
      return
    }
    if (event.code === 'KeyC') {
      event.preventDefault()
      toggleCamera()
      return
    }
    const mapped = keyMap[event.code]
    if (mapped) {
      keys[mapped] = true
      event.preventDefault()
    }
  }

  const onKeyUp = (event: KeyboardEvent): void => {
    const mapped = keyMap[event.code]
    if (mapped) {
      keys[mapped] = false
      event.preventDefault()
    }
  }

  const onBlur = (): void => {
    for (const k of Object.keys(keys) as Array<keyof FlightKeys>) keys[k] = false
    resetStick()
  }

  const onResize = (): void => {
    camera.aspect = window.innerWidth / window.innerHeight
    camera.updateProjectionMatrix()
    renderer.setSize(window.innerWidth, window.innerHeight)
    map?.resize()
  }

  window.addEventListener('keydown', onKeyDown, true)
  window.addEventListener('keyup', onKeyUp, true)
  window.addEventListener('blur', onBlur)
  window.addEventListener('resize', onResize)
  exitButton?.addEventListener('click', close)

  let hudFrame = 0
  const updateHud = (): void => {
    hudFrame = (hudFrame + 1) % 3
    if (hudFrame !== 0) return
    if (altEl) altEl.textContent = String(Math.round(vehicle.altitude))
    if (spdEl) spdEl.textContent = String(Math.round(vehicle.speed * 3.6))
    if (hdgEl) {
      const heading =
        ((((vehicle.yaw * 180) / Math.PI) % 360) + 360) % 360
      hdgEl.textContent = String(Math.round(heading) % 360).padStart(3, '0')
    }
  }

  /** True when the point sits inside a baked OSM water polygon. */
  const isWaterAt = (x: number, z: number): boolean => {
    return bakedWater?.isWater(x, z) ?? false
  }

  /** The dog is blocked by water and by building volumes at body height. */
  const dogBlockedAt = (x: number, z: number): boolean => {
    if (isWaterAt(x, z)) return true
    return collider?.isSolidAt(x, z, DOG_HEIGHT) ?? false
  }

  /** The boat may only travel where there is water. */
  const boatBlockedAt = (x: number, z: number): boolean => {
    return !isWaterAt(x, z)
  }

  /** The drone is blocked by any building volume its body overlaps. */
  const droneBlockedAt = (x: number, z: number): boolean => {
    if (!collider) return false
    const y = vehicle.position.y
    return (
      collider.isSolidAt(x, z, y - DRONE_CLEARANCE) ||
      collider.isSolidAt(x, z, y) ||
      collider.isSolidAt(x, z, y + DRONE_CLEARANCE)
    )
  }

  const blockedTests: Record<SimKind, (x: number, z: number) => boolean> = {
    drone: droneBlockedAt,
    dog: dogBlockedAt,
    boat: boatBlockedAt,
  }

  const blockedAt = (x: number, z: number): boolean => {
    const test = blockedTests[kind]
    if (test(x, z)) return true
    const radius = mode.radius
    for (let i = 0; i < 12; i++) {
      const angle = (i / 12) * Math.PI * 2
      if (
        test(
          x + Math.cos(angle) * radius,
          z + Math.sin(angle) * radius,
        )
      ) {
        return true
      }
    }
    return false
  }

  /** Reverts the blocked axis so the vehicle slides along the obstacle. */
  const resolveBlock = (prevX: number, prevZ: number): void => {
    const impact = Math.hypot(vehicle.velocity.x, vehicle.velocity.z)
    const canKeepX = !blockedAt(vehicle.position.x, prevZ)
    const canKeepZ = !blockedAt(prevX, vehicle.position.z)
    if (canKeepX) {
      vehicle.position.z = prevZ
      vehicle.velocity.z = 0
    } else if (canKeepZ) {
      vehicle.position.x = prevX
      vehicle.velocity.x = 0
    } else {
      vehicle.position.x = prevX
      vehicle.position.z = prevZ
      vehicle.velocity.x = 0
      vehicle.velocity.z = 0
    }
    triggerImpact(impact)
  }

  let smoothedPitch = mode.chase.pitch
  let smoothedZoom = mode.chase.zoom
  const droneEuler = new THREE.Euler(0, 0, 0, 'YXZ')
  const originNdc = new THREE.Vector3()
  const clock = { last: performance.now() }
  let elapsed = 0
  let humFrame = 0
  const tick = (): void => {
    frame = requestAnimationFrame(tick)
    const now = performance.now()
    const dt = Math.min((now - clock.last) / 1000, 0.05)
    clock.last = now
    elapsed += dt

    if (mapLoaded) {
      if (!colliderBuilt) {
        if (now - lastColliderBuild > MAP_COLLIDER_INTERVAL) {
          lastColliderBuild = now
          rebuildMapCollider()
        }
      } else {
        const dx = vehicle.position.x - buildAnchorX
        const dz = vehicle.position.z - buildAnchorZ
        const moved =
          dx * dx + dz * dz > 50 * 50 ||
          Math.abs(vehicle.altitude - buildAnchorAlt) > 40
        if (moved && now - lastColliderBuild >= 500) {
          lastColliderBuild = now
          rebuildMapCollider()
        }
      }
    }

    const prevX = vehicle.position.x
    const prevY = vehicle.position.y
    const prevZ = vehicle.position.z
    const prevVy = vehicle.velocity.y

    vehicle.update(dt, keys)

    if (impactCooldown > 0) impactCooldown = Math.max(0, impactCooldown - dt)

    if (kind === 'drone') {
      // Hitting the ground.
      if (
        vehicle.position.y <= MIN_ALTITUDE + 0.001 &&
        prevY > MIN_ALTITUDE + 0.001 &&
        prevVy < 0
      ) {
        triggerImpact(-prevVy)
      }

      if (collider) {
        const centerHeight = collider.heightAt(
          vehicle.position.x,
          vehicle.position.z,
        )
        if (
          centerHeight > 0 &&
          prevY >= centerHeight + DRONE_CLEARANCE &&
          vehicle.position.y < centerHeight + DRONE_CLEARANCE
        ) {
          // Descending onto a roof: rest on it instead of sinking through.
          vehicle.position.y = centerHeight + DRONE_CLEARANCE
          const landing = Math.abs(vehicle.velocity.y)
          if (vehicle.velocity.y < 0) vehicle.velocity.y = 0
          triggerImpact(landing)
        } else if (blockedAt(vehicle.position.x, vehicle.position.z)) {
          resolveBlock(prevX, prevZ)
          // After horizontal resolution, if still inside building volume, push up to roof.
          const newHeight = collider.heightAt(vehicle.position.x, vehicle.position.z)
          if (newHeight > 0 && vehicle.position.y < newHeight + DRONE_CLEARANCE) {
            vehicle.position.y = newHeight + DRONE_CLEARANCE
            if (vehicle.velocity.y < 0) vehicle.velocity.y = 0
          }
        }
      }
    } else if (blockedAt(vehicle.position.x, vehicle.position.z)) {
      resolveBlock(prevX, prevZ)
    }

    if (kind === 'drone') {
      const drone = vehicle as DroneFlight
      // The drone always stays nose-forward on screen; yaw turns the world.
      droneEuler.set(drone.pitch, 0, drone.roll, 'YXZ')
      model.group.quaternion.setFromEuler(droneEuler)
    } else {
      // Both models are built facing -Z, which is screen-forward at yaw 0.
      // Heading is applied by rotating the map bearing, so the model must stay
      // fixed relative to the camera or it would turn twice.
      model.group.rotation.set(0, 0, 0)
      const baseY = mode.camera.position[1]
      const bob =
        kind === 'dog'
          ? Math.sin(elapsed * 6) * 0.012 * Math.min(1, vehicle.speed / 4)
          : Math.sin(elapsed * 1.7) * 0.05
      camera.position.y = baseY + bob
      if (kind === 'boat') {
        camera.position.x = Math.sin(elapsed * 1.2) * 0.05
      }
      camera.lookAt(lookX, lookY, lookZ)
    }
    model.update(dt, vehicle.speed)

    if (map && mapLoaded) {
      const center = positionToLngLat(vehicle.position.x, vehicle.position.z)
      const isFpv = cameraMode === 'fpv'
      let screenOffset: number
      if (kind === 'drone') {
        screenOffset =
          window.innerHeight *
          (isFpv ? FPV_SCREEN_OFFSET : DRONE_SCREEN_OFFSET)
      } else if (isFpv) {
        screenOffset = 0
      } else {
        // Pin the map's centre to the model's ground contact on screen.
        camera.updateMatrixWorld()
        originNdc.set(0, 0, 0).project(camera)
        screenOffset = (-originNdc.y * window.innerHeight) / 2
      }

      const targetPitch = isFpv
        ? mode.fpv.pitch
        : mode.chase.pitch + Math.min(5, vehicle.speed * 0.12)
      const targetZoom =
        kind === 'drone'
          ? THREE.MathUtils.clamp(
              18.8 - Math.log2(vehicle.altitude / 35),
              14.2,
              18.8,
            ) + (isFpv ? mode.fpv.zoomBoost : 0)
          : mode.chase.zoom + (isFpv ? mode.fpv.zoomBoost : 0)
      smoothedPitch = THREE.MathUtils.damp(smoothedPitch, targetPitch, 4, dt)
      smoothedZoom = THREE.MathUtils.damp(smoothedZoom, targetZoom, 4, dt)
      // The map center is the vehicle's ground point, so bearing rotates the
      // world around the vehicle.
      // jumpTo has no offset option; padding shifts the centre point by
      // (top - bottom) / 2 vertically, the same shift easeTo's offset applied.
      map.jumpTo({
        center,
        bearing: (-vehicle.yaw * 180) / Math.PI,
        pitch: smoothedPitch,
        zoom: smoothedZoom,
        padding: {
          top: Math.max(0, screenOffset * 2),
          bottom: Math.max(0, -screenOffset * 2),
          left: 0,
          right: 0,
        },
      })
    }

    humFrame = (humFrame + 1) % 6
    if (humFrame === 0) {
      if (kind === 'drone') setDroneHum(vehicle.speed)
      else setSurfaceHum(vehicle.speed)
    }
    updateHud()
    renderer.render(scene, camera)
  }

  active = close
  startHum()
  toast('Loading Singapore…', 6000)
  const coarsePointer = window.matchMedia('(pointer: coarse)').matches
  window.setTimeout(() => {
    if (!closed) toast(coarsePointer ? mode.touchHint : mode.hint, 4200)
  }, 1800)
  tick()
}
