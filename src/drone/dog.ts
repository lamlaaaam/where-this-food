import * as THREE from 'three'

export interface DogModel {
  group: THREE.Group
  update(dt: number, speed: number): void
}

const MODEL_SCALE = 0.22

/**
 * Low-poly robot dog: graphite body, orange armour, cyan sensors and four
 * articulated legs. The root group stays at the origin; the simulator moves
 * the world around it.
 */
export function createDog(): DogModel {
  const group = new THREE.Group()
  const ground = new THREE.Group()
  ground.scale.setScalar(MODEL_SCALE)
  group.add(ground)
  const visual = new THREE.Group()
  visual.scale.setScalar(MODEL_SCALE)
  group.add(visual)

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x4b5866,
    metalness: 0.55,
    roughness: 0.42,
  })
  const panelMat = new THREE.MeshStandardMaterial({
    color: 0x6a7885,
    metalness: 0.4,
    roughness: 0.38,
  })
  const jointMat = new THREE.MeshStandardMaterial({
    color: 0x252d36,
    metalness: 0.6,
    roughness: 0.5,
  })
  const accentMat = new THREE.MeshStandardMaterial({
    color: 0xff9f43,
    metalness: 0.3,
    roughness: 0.35,
    emissive: 0xff6a00,
    emissiveIntensity: 0.22,
  })
  const eyeMat = new THREE.MeshStandardMaterial({
    color: 0x9ffcff,
    metalness: 0.1,
    roughness: 0.2,
    emissive: 0x22e0ff,
    emissiveIntensity: 1.9,
  })
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xff1a1a,
    emissiveIntensity: 1.4,
  })

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.52, 24),
    new THREE.MeshBasicMaterial({
      color: 0x000000,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
    }),
  )
  shadow.rotation.x = -Math.PI / 2
  shadow.position.y = 0.02
  shadow.scale.set(0.85, 1.5, 1)
  ground.add(shadow)

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.28, 0.95), bodyMat)
  body.position.y = 0.5
  visual.add(body)

  const backPanel = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.1, 0.62),
    panelMat,
  )
  backPanel.position.set(0, 0.66, 0.06)
  visual.add(backPanel)

  const chest = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 0.3), panelMat)
  chest.position.set(0, 0.52, -0.5)
  visual.add(chest)

  const neck = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.26), bodyMat)
  neck.position.set(0, 0.58, -0.62)
  neck.rotation.x = -0.3
  visual.add(neck)

  const head = new THREE.Group()
  head.position.set(0, 0.66, -0.78)
  head.rotation.x = -0.08
  visual.add(head)

  const skull = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.32), panelMat)
  head.add(skull)

  const snout = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.12, 0.2), bodyMat)
  snout.position.set(0, -0.06, -0.22)
  head.add(snout)

  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), eyeMat)
    eye.position.set(sx * 0.09, 0.04, -0.17)
    head.add(eye)

    const ear = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), accentMat)
    ear.position.set(sx * 0.12, 0.17, -0.01)
    ear.rotation.z = sx * 0.2
    head.add(ear)
  }

  const sensor = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.07, 0.06, 12),
    jointMat,
  )
  sensor.position.set(0, 0.7, 0.08)
  visual.add(sensor)

  const sensorLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.035, 10, 8),
    eyeMat,
  )
  sensorLight.position.set(0, 0.735, 0.08)
  visual.add(sensorLight)

  const tail = new THREE.Group()
  tail.position.set(0, 0.64, 0.55)
  tail.rotation.x = 0.6
  visual.add(tail)

  const tailRod = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.025, 0.42, 8),
    jointMat,
  )
  tailRod.position.y = 0.21
  tail.add(tailRod)

  const tailLed = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), ledMat)
  tailLed.position.y = 0.43
  tail.add(tailLed)

  const legs: Array<{ group: THREE.Group; offset: number }> = []
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const leg = new THREE.Group()
      leg.position.set(sx * 0.27, 0.46, sz * 0.28)

      const upper = new THREE.Mesh(
        new THREE.BoxGeometry(0.08, 0.26, 0.08),
        jointMat,
      )
      upper.position.y = -0.13
      leg.add(upper)

      const lower = new THREE.Mesh(
        new THREE.BoxGeometry(0.06, 0.24, 0.06),
        bodyMat,
      )
      lower.position.y = -0.37
      leg.add(lower)

      const foot = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.05, 0.16),
        accentMat,
      )
      foot.position.set(0, -0.51, -0.02)
      leg.add(foot)

      visual.add(leg)
      // Trot pattern: front-left with rear-right, front-right with rear-left.
      legs.push({ group: leg, offset: sx === sz ? 0 : Math.PI })
    }
  }

  let elapsed = 0
  let phase = 0
  let stride = 0

  return {
    group,
    update(dt: number, speed: number): void {
      elapsed += dt
      const moving = speed > 0.15
      stride = THREE.MathUtils.damp(stride, moving ? 0.5 : 0, 6, dt)
      phase += dt * (2.2 + speed * 1.9)

      for (const leg of legs) {
        leg.group.rotation.x = Math.sin(phase + leg.offset) * stride
      }

      visual.position.y =
        Math.sin(elapsed * 2.4) * 0.008 + Math.sin(phase * 2) * stride * 0.03
      tail.rotation.z = Math.sin(elapsed * 7) * 0.18
      head.rotation.x = -0.08 + Math.sin(elapsed * 2.2) * 0.02
      eyeMat.emissiveIntensity = 1.6 + Math.sin(elapsed * 5) * 0.4
    },
  }
}
