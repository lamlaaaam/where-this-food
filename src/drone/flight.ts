import * as THREE from 'three'

export interface FlightKeys {
  forward: boolean
  back: boolean
  left: boolean
  right: boolean
  yawLeft: boolean
  yawRight: boolean
  up: boolean
  down: boolean
}

const MAX_TILT = THREE.MathUtils.degToRad(30)
const YAW_RATE = 2.1
const HOVER_THRUST = 9.8
const LIFT_THRUST = 7
const HORIZONTAL_DRAG = 0.28
const HORIZONTAL_THRUST_BOOST = 2.5
const VERTICAL_DRAG = 1.1
const MAX_HORIZONTAL_SPEED = 62
const MAX_VERTICAL_SPEED = 20
export const MIN_ALTITUDE = 2.6
const MAX_ALTITUDE = 500
const BOUNDS = 1800
const SPAWN = new THREE.Vector3(0, 150, 120)

/** Keeps a vehicle inside the baked city bounds, stopping it at the edge. */
export function clampToBounds(
  position: THREE.Vector3,
  velocity: THREE.Vector3,
  bounds = BOUNDS,
): void {
  if (Math.abs(position.x) > bounds) {
    position.x = THREE.MathUtils.clamp(position.x, -bounds, bounds)
    velocity.x = 0
  }
  if (Math.abs(position.z) > bounds) {
    position.z = THREE.MathUtils.clamp(position.z, -bounds, bounds)
    velocity.z = 0
  }
}

/**
 * Arcade drone flight model. The drone hovers when level; tilting it redirects
 * the thrust, so pitch and roll are what actually move it around the bay.
 */
export class DroneFlight {
  readonly position = SPAWN.clone()
  readonly velocity = new THREE.Vector3()
  readonly quaternion = new THREE.Quaternion()
  yaw = 0
  pitch = 0
  roll = 0

  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ')
  private readonly up = new THREE.Vector3()

  get altitude(): number {
    return this.position.y
  }

  get speed(): number {
    return this.velocity.length()
  }

  reset(): void {
    this.position.copy(SPAWN)
    this.velocity.set(0, 0, 0)
    this.yaw = 0
    this.pitch = 0
    this.roll = 0
    this.euler.set(0, 0, 0, 'YXZ')
    this.quaternion.identity()
  }

  update(dt: number, keys: FlightKeys): void {
    const pitchInput = (keys.back ? 1 : 0) - (keys.forward ? 1 : 0)
    const rollInput = (keys.left ? 1 : 0) - (keys.right ? 1 : 0)
    const yawInput = (keys.yawLeft ? 1 : 0) - (keys.yawRight ? 1 : 0)
    const liftInput = (keys.up ? 1 : 0) - (keys.down ? 1 : 0)

    this.pitch = THREE.MathUtils.damp(this.pitch, pitchInput * MAX_TILT, 5, dt)
    this.roll = THREE.MathUtils.damp(this.roll, rollInput * MAX_TILT, 5, dt)
    this.yaw += yawInput * YAW_RATE * dt

    this.euler.set(this.pitch, this.yaw, this.roll, 'YXZ')
    this.quaternion.setFromEuler(this.euler)

    // Thrust acts along the drone's local up axis. Compensating the hover
    // thrust keeps the altitude stable while it is banked, so tilting moves the
    // drone sideways instead of dropping it out of the sky.
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion)
    const hover = HOVER_THRUST / Math.max(0.55, this.up.y)
    const thrust = hover + liftInput * LIFT_THRUST
    this.velocity.addScaledVector(this.up, thrust * dt)

    // Arcade assist: forward flight stays quick without needing a steep tilt.
    const horizontalBoost = thrust * (HORIZONTAL_THRUST_BOOST - 1) * dt
    this.velocity.x += this.up.x * horizontalBoost
    this.velocity.z += this.up.z * horizontalBoost
    this.velocity.y -= HOVER_THRUST * dt

    const horizontalDrag = Math.exp(-HORIZONTAL_DRAG * dt)
    this.velocity.x *= horizontalDrag
    this.velocity.z *= horizontalDrag
    this.velocity.y *= Math.exp(-VERTICAL_DRAG * dt)

    const horizontalSpeed = Math.hypot(this.velocity.x, this.velocity.z)
    if (horizontalSpeed > MAX_HORIZONTAL_SPEED) {
      const scale = MAX_HORIZONTAL_SPEED / horizontalSpeed
      this.velocity.x *= scale
      this.velocity.z *= scale
    }
    this.velocity.y = THREE.MathUtils.clamp(
      this.velocity.y,
      -MAX_VERTICAL_SPEED,
      MAX_VERTICAL_SPEED,
    )

    this.position.addScaledVector(this.velocity, dt)

    if (this.position.y < MIN_ALTITUDE) {
      this.position.y = MIN_ALTITUDE
      if (this.velocity.y < 0) this.velocity.y = 0
    } else if (this.position.y > MAX_ALTITUDE) {
      this.position.y = MAX_ALTITUDE
      if (this.velocity.y > 0) this.velocity.y = 0
    }

    clampToBounds(this.position, this.velocity)
  }
}
