import * as THREE from 'three'
import { BOUNDS, type FlightKeys } from './flight'

export interface SurfaceOptions {
  spawn: { x: number; z: number; y?: number }
  maxSpeed: number
  acceleration: number
  drag: number
  turnRate: number
  /** Fraction of forward acceleration available for sideways strafing. */
  lateralFactor: number
}

/**
 * Flat-plane movement for the dog and boat. It keeps the same W/S/A/D/Q/E
 * semantics as the drone, but locks altitude and uses ground/water physics
 * instead of thrust and lift.
 */
export class SurfaceVehicle {
  readonly position = new THREE.Vector3()
  readonly velocity = new THREE.Vector3()
  yaw = 0

  private readonly options: SurfaceOptions
  private readonly spawn: THREE.Vector3
  private readonly forward = new THREE.Vector3()
  private readonly right = new THREE.Vector3()
  private readonly accel = new THREE.Vector3()

  constructor(options: SurfaceOptions) {
    this.options = options
    this.spawn = new THREE.Vector3(
      options.spawn.x,
      options.spawn.y ?? 0,
      options.spawn.z,
    )
    this.position.copy(this.spawn)
  }

  get speed(): number {
    return Math.hypot(this.velocity.x, this.velocity.z)
  }

  get altitude(): number {
    return this.position.y
  }

  reset(): void {
    this.position.copy(this.spawn)
    this.velocity.set(0, 0, 0)
    this.yaw = 0
  }

  update(dt: number, keys: FlightKeys): void {
    const forwardInput = (keys.forward ? 1 : 0) - (keys.back ? 1 : 0)
    const strafeInput = (keys.right ? 1 : 0) - (keys.left ? 1 : 0)
    const yawInput = (keys.yawLeft ? 1 : 0) - (keys.yawRight ? 1 : 0)

    this.yaw += yawInput * this.options.turnRate * dt

    this.forward.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw))
    this.right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw))

    this.accel.set(0, 0, 0)
    this.accel.addScaledVector(
      this.forward,
      forwardInput * this.options.acceleration,
    )
    this.accel.addScaledVector(
      this.right,
      strafeInput * this.options.acceleration * this.options.lateralFactor,
    )
    this.velocity.addScaledVector(this.accel, dt)

    const drag = Math.exp(-this.options.drag * dt)
    this.velocity.x *= drag
    this.velocity.z *= drag

    const speed = this.speed
    if (speed > this.options.maxSpeed) {
      const scale = this.options.maxSpeed / speed
      this.velocity.x *= scale
      this.velocity.z *= scale
    }

    this.position.addScaledVector(this.velocity, dt)
    this.position.y = this.spawn.y

    if (Math.abs(this.position.x) > BOUNDS) {
      this.position.x = THREE.MathUtils.clamp(this.position.x, -BOUNDS, BOUNDS)
      this.velocity.x = 0
    }
    if (Math.abs(this.position.z) > BOUNDS) {
      this.position.z = THREE.MathUtils.clamp(this.position.z, -BOUNDS, BOUNDS)
      this.velocity.z = 0
    }
  }
}
