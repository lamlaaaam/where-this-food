import * as THREE from 'three'

export interface DroneModel {
  group: THREE.Group
  update(dt: number, speed: number): void
}

const ROTOR_OFFSET = 1.18
const ROTOR_BLADE_LENGTH = 1.15
/** Rotor tip-to-tip width of the unscaled model, in model units. */
const MODEL_SPAN = (ROTOR_OFFSET + ROTOR_BLADE_LENGTH / 2) * 2
/** Real-world rotor tip-to-tip width, in metres. */
export const DRONE_WINGSPAN = 1

/**
 * A low-poly quadcopter built from primitives: body, four arms with spinning
 * props, a forward camera gimbal, navigation LEDs and landing skids. The root
 * group is moved/rotated by the simulator; the visual child handles bobbing so
 * the flight transform is never overwritten.
 */
export function createDrone(): DroneModel {
  const group = new THREE.Group()
  const visual = new THREE.Group()
  // Build the model at a readable size, then shrink it to a real 1 m span.
  visual.scale.setScalar(DRONE_WINGSPAN / MODEL_SPAN)
  group.add(visual)

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x3a4655,
    metalness: 0.6,
    roughness: 0.36,
  })
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xffb020,
    metalness: 0.45,
    roughness: 0.3,
    emissive: 0xff7a00,
    emissiveIntensity: 0.28,
  })
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x11161d,
    metalness: 0.5,
    roughness: 0.6,
  })
  const rotorMat = new THREE.MeshStandardMaterial({
    color: 0xaab6c2,
    metalness: 0.8,
    roughness: 0.25,
    transparent: true,
    opacity: 0.5,
  })
  const lensMat = new THREE.MeshStandardMaterial({
    color: 0x14202c,
    metalness: 0.9,
    roughness: 0.1,
  })
  const ledRed = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xff1a1a,
    emissiveIntensity: 1.6,
  })
  const ledGreen = new THREE.MeshStandardMaterial({
    color: 0x4dff9a,
    emissive: 0x1aff7a,
    emissiveIntensity: 1.6,
  })

  const body = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.4, 1.9), bodyMat)
  body.position.y = 0.1
  visual.add(body)

  const shell = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.14, 0.95), accentMat)
  shell.position.set(0, 0.37, 0.05)
  visual.add(shell)

  const rotors: THREE.Group[] = []
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 1.5), darkMat)
      arm.position.set(sx * 0.62, 0.08, sz * 0.62)
      arm.rotation.y = Math.atan2(sx, sz)
      visual.add(arm)

      const motor = new THREE.Mesh(
        new THREE.CylinderGeometry(0.13, 0.15, 0.24, 12),
        bodyMat,
      )
      motor.position.set(sx * ROTOR_OFFSET, 0.14, sz * ROTOR_OFFSET)
      visual.add(motor)

      const rotor = new THREE.Group()
      rotor.position.set(sx * ROTOR_OFFSET, 0.3, sz * ROTOR_OFFSET)
      const bladeA = new THREE.Mesh(
        new THREE.BoxGeometry(ROTOR_BLADE_LENGTH, 0.02, 0.09),
        rotorMat,
      )
      const bladeB = new THREE.Mesh(
        new THREE.BoxGeometry(0.09, 0.02, ROTOR_BLADE_LENGTH),
        rotorMat,
      )
      rotor.add(bladeA, bladeB)
      visual.add(rotor)
      rotors.push(rotor)
    }
  }

  const gimbal = new THREE.Mesh(new THREE.SphereGeometry(0.18, 12, 10), darkMat)
  gimbal.position.set(0, -0.08, -0.98)
  visual.add(gimbal)

  const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.12, 12), lensMat)
  lens.rotation.x = Math.PI / 2
  lens.position.set(0, -0.08, -1.1)
  visual.add(lens)

  const frontLed = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), ledGreen)
  frontLed.position.set(0, 0.12, -1.02)
  const rearLed = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 8), ledRed)
  rearLed.position.set(0, 0.12, 1.02)
  visual.add(frontLed, rearLed)

  for (const sx of [-0.45, 0.45]) {
    const skid = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.06, 1.1), darkMat)
    skid.position.set(sx, -0.32, 0)
    visual.add(skid)
    for (const sz of [-0.4, 0.4]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.22, 0.06), darkMat)
      leg.position.set(sx, -0.21, sz)
      visual.add(leg)
    }
  }

  let elapsed = 0
  return {
    group,
    update(dt: number, speed: number): void {
      elapsed += dt
      const spin = (26 + speed * 1.6) * dt
      for (const rotor of rotors) rotor.rotation.y += spin
      visual.position.y = Math.sin(elapsed * 3.2) * 0.035
      ledRed.emissiveIntensity = 1.1 + Math.sin(elapsed * 8) * 0.5
    },
  }
}
