import * as THREE from 'three'
import maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { createDrone, DRONE_WINGSPAN } from './drone'
import { DroneFlight, MIN_ALTITUDE, type FlightKeys } from './flight'
import { createBuildingCollider, type BuildingCollider } from './collision'
import { setDroneHum, startDroneHum, stopDroneHum } from '../ui/sound'

let active: (() => void) | null = null

export function isDroneSimOpen(): boolean {
  return active !== null
}

const ORIGIN = { lat: 1.281, lng: 103.858 }
const M_PER_DEG_LAT = 110540
const M_PER_DEG_LNG = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180)
const DRONE_SCREEN_OFFSET = 0.165
const FPV_SCREEN_OFFSET = 0.08
const DRONE_CLEARANCE = 0.35
const DRONE_RADIUS = DRONE_WINGSPAN / 2 + 0.05
const SHAKE_MS = 340

const OVERLAY_HTML = `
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
          <span>DRONE MODE</span>
          <small>Marina Bay · Singapore · © OpenStreetMap / OpenFreeMap</small>
        </div>
        <button class="drone-exit" id="drone-exit" type="button">Exit <kbd>Esc</kbd></button>
      </div>
      <div class="drone-bottom">
        <div class="drone-controls">
          <span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> pitch / roll</span>
          <span><kbd>Q</kbd><kbd>E</kbd> yaw</span>
          <span><kbd>Space</kbd><kbd>Shift</kbd> altitude</span>
          <span><kbd>R</kbd> reset</span>
          <span><kbd>C</kbd> camera</span>
        </div>
        <div class="drone-readout">
          <div><span>ALT</span><strong id="drone-alt">--</strong><em>m</em></div>
          <div><span>SPD</span><strong id="drone-spd">--</strong><em>km/h</em></div>
        </div>
      </div>
    </div>
    <div class="drone-toast" id="drone-toast" role="status"></div>
  </div>
`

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

/** Opens the full-screen drone simulator. Returns immediately; Esc closes it. */
export function startDroneSim(onClose?: () => void): void {
  if (active) {
    onClose?.()
    return
  }

  const previousFocus = document.activeElement as HTMLElement | null
  const overlay = document.createElement('div')
  overlay.className = 'drone-sim'
  overlay.innerHTML = OVERLAY_HTML
  document.body.appendChild(overlay)

  const mapElement = overlay.querySelector<HTMLElement>('#drone-map')
  const canvas = overlay.querySelector<HTMLCanvasElement>('.drone-canvas')
  if (!mapElement || !canvas) {
    overlay.remove()
    onClose?.()
    return
  }

  const flight = new DroneFlight()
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
    Space: 'up',
    ShiftLeft: 'down',
    ShiftRight: 'down',
  }

  let cameraMode: 'chase' | 'fpv' = 'chase'
  let closed = false
  let frame = 0
  let mapLoaded = false

  const toastEl = overlay.querySelector<HTMLElement>('#drone-toast')
  const altEl = overlay.querySelector<HTMLElement>('#drone-alt')
  const spdEl = overlay.querySelector<HTMLElement>('#drone-spd')
  const exitButton = overlay.querySelector<HTMLButtonElement>('#drone-exit')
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
  fetch(`${import.meta.env.BASE_URL}drone/singapore.json`)
    .then((response) => (response.ok ? response.json() : null))
    .then((data: { buildings?: number[][] } | null) => {
      if (!closed && data?.buildings) {
        collider = createBuildingCollider({ buildings: data.buildings })
      }
    })
    .catch(() => {
      // Collision is best-effort; the map still works without it.
    })

  let map: maplibregl.Map | null = null
  try {
    map = new maplibregl.Map({
      container: mapElement,
      style: 'https://tiles.openfreemap.org/styles/liberty',
      center: [ORIGIN.lng, ORIGIN.lat],
      zoom: 16.8,
      pitch: 64,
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
      overlay.classList.add('is-ready')
      const style = map.getStyle()
      for (const layer of style.layers ?? []) {
        if (layer.type === 'symbol') {
          map.setLayoutProperty(layer.id, 'visibility', 'none')
        }
        if (layer.type === 'fill-extrusion') {
          map.setPaintProperty(layer.id, 'fill-extrusion-opacity', 1)
        }
      }
      if (map.getLayer('background')) {
        map.setPaintProperty('background', 'background-color', '#0b1524')
      }
    })
  }

  const renderer = new THREE.WebGLRenderer({
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: 'high-performance',
  })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(window.innerWidth, window.innerHeight)
  renderer.setClearColor(0x000000, 0)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.15

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(
    45,
    window.innerWidth / window.innerHeight,
    0.1,
    200,
  )
  camera.position.set(0, 1.62, 9.5)
  camera.lookAt(0, 1.24, 0)

  const drone = createDrone()
  scene.add(drone.group)

  const hemisphere = new THREE.HemisphereLight(0xbfd8ff, 0x1a2230, 1.7)
  const key = new THREE.DirectionalLight(0xffb36b, 3)
  key.position.set(-7, 11, 9)
  const rim = new THREE.DirectionalLight(0x4d7cff, 1.4)
  rim.position.set(8, 4, -7)
  const droneFill = new THREE.PointLight(0xffe0b0, 14, 26, 2)
  droneFill.position.set(2.5, 5, 7)
  scene.add(hemisphere, key, rim, droneFill)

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
    if (toastTimer !== null) window.clearTimeout(toastTimer)
    if (shakeTimer !== null) window.clearTimeout(shakeTimer)
    stopDroneHum()
    disposeScene(scene)
    renderer.dispose()
    renderer.forceContextLoss()
    if (map) map.remove()
    overlay.remove()
    previousFocus?.focus?.()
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
    if (event.code === 'KeyR') {
      event.preventDefault()
      flight.reset()
      toast('Drone reset')
      return
    }
    if (event.code === 'KeyC') {
      event.preventDefault()
      cameraMode = cameraMode === 'chase' ? 'fpv' : 'chase'
      overlay.classList.toggle('is-fpv', cameraMode === 'fpv')
      toast(cameraMode === 'chase' ? 'Chase camera' : 'First-person camera')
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
    if (altEl) altEl.textContent = String(Math.round(flight.altitude))
    if (spdEl) spdEl.textContent = String(Math.round(flight.speed * 3.6))
  }

  let smoothedPitch = 64
  let smoothedZoom = 16.8
  const droneEuler = new THREE.Euler(0, 0, 0, 'YXZ')
  const clock = { last: performance.now() }
  const tick = (): void => {
    frame = requestAnimationFrame(tick)
    const now = performance.now()
    const dt = Math.min((now - clock.last) / 1000, 0.05)
    clock.last = now

    const prevX = flight.position.x
    const prevY = flight.position.y
    const prevZ = flight.position.z
    const prevVy = flight.velocity.y

    flight.update(dt, keys)

    if (impactCooldown > 0) impactCooldown = Math.max(0, impactCooldown - dt)

    // Hitting the ground.
    if (
      flight.position.y <= MIN_ALTITUDE + 0.001 &&
      prevY > MIN_ALTITUDE + 0.001 &&
      prevVy < 0
    ) {
      triggerImpact(-prevVy)
    }

    if (collider) {
      const activeCollider = collider
      const radius = DRONE_RADIUS
      const nearbyHeight = (x: number, z: number): number =>
        Math.max(
          activeCollider.heightAt(x, z),
          activeCollider.heightAt(x + radius, z),
          activeCollider.heightAt(x - radius, z),
          activeCollider.heightAt(x, z + radius),
          activeCollider.heightAt(x, z - radius),
        )
      const isBlocked = (x: number, z: number): boolean => {
        const height = nearbyHeight(x, z)
        return height > 0 && flight.position.y < height + DRONE_CLEARANCE
      }

      const centerHeight = activeCollider.heightAt(
        flight.position.x,
        flight.position.z,
      )
      if (
        centerHeight > 0 &&
        prevY >= centerHeight + DRONE_CLEARANCE &&
        flight.position.y < centerHeight + DRONE_CLEARANCE
      ) {
        // Descending onto a roof: rest on it instead of sinking through.
        flight.position.y = centerHeight + DRONE_CLEARANCE
        const landing = Math.abs(flight.velocity.y)
        if (flight.velocity.y < 0) flight.velocity.y = 0
        triggerImpact(landing)
      } else if (isBlocked(flight.position.x, flight.position.z)) {
        // Hit a wall: slide along whichever axis is still free.
        const impact = Math.hypot(flight.velocity.x, flight.velocity.z)
        const canKeepX = !isBlocked(flight.position.x, prevZ)
        const canKeepZ = !isBlocked(prevX, flight.position.z)
        if (canKeepX) {
          flight.position.z = prevZ
          flight.velocity.z = 0
        } else if (canKeepZ) {
          flight.position.x = prevX
          flight.velocity.x = 0
        } else {
          flight.position.x = prevX
          flight.position.z = prevZ
          flight.velocity.x = 0
          flight.velocity.z = 0
        }
        triggerImpact(impact)
      }
    }

    // The drone always stays nose-forward on screen; yaw turns the world.
    droneEuler.set(flight.pitch, 0, flight.roll, 'YXZ')
    drone.group.quaternion.setFromEuler(droneEuler)
    drone.update(dt, flight.speed)

    if (map && mapLoaded) {
      const center = positionToLngLat(flight.position.x, flight.position.z)
      const targetPitch =
        cameraMode === 'fpv'
          ? 80
          : 64 + Math.min(5, flight.speed * 0.12)
      const targetZoom =
        THREE.MathUtils.clamp(
          18.8 - Math.log2(flight.altitude / 35),
          14.2,
          18.8,
        ) + (cameraMode === 'fpv' ? 0.35 : 0)
      smoothedPitch = THREE.MathUtils.damp(
        smoothedPitch,
        targetPitch,
        4,
        dt,
      )
      smoothedZoom = THREE.MathUtils.damp(smoothedZoom, targetZoom, 4, dt)
      // The map center is the drone's ground point, so bearing rotates the
      // world around the drone. The offset pins that point to the drone model.
      const screenOffset =
        window.innerHeight *
        (cameraMode === 'fpv' ? FPV_SCREEN_OFFSET : DRONE_SCREEN_OFFSET)
      map.easeTo({
        center,
        bearing: (-flight.yaw * 180) / Math.PI,
        pitch: smoothedPitch,
        zoom: smoothedZoom,
        offset: [0, screenOffset],
        duration: 0,
      })
    }

    setDroneHum(flight.speed)
    updateHud()
    renderer.render(scene, camera)
  }

  active = close
  startDroneHum()
  toast('Loading Singapore…', 6000)
  setTimeout(() => {
    if (!closed) {
      toast('WASD to fly · Space/Shift for altitude · Esc to exit', 4200)
    }
  }, 1800)
  tick()
}
