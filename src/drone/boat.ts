import * as THREE from 'three'

export interface BoatModel {
  group: THREE.Group
  update(dt: number, speed: number): void
}

const MODEL_SCALE = 0.3

/** A foam texture with soft edges, used for the wake and hull wash. */
function createFoamTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 256
  const context = canvas.getContext('2d')
  if (context) {
    const length = context.createLinearGradient(0, 0, 0, 256)
    length.addColorStop(0, 'rgba(255, 255, 255, 0.9)')
    length.addColorStop(0.3, 'rgba(214, 242, 255, 0.45)')
    length.addColorStop(1, 'rgba(190, 232, 255, 0)')
    context.fillStyle = length
    context.fillRect(0, 0, 64, 256)

    const edge = context.createLinearGradient(0, 0, 64, 0)
    edge.addColorStop(0, 'rgba(255, 255, 255, 0)')
    edge.addColorStop(0.28, 'rgba(255, 255, 255, 1)')
    edge.addColorStop(0.72, 'rgba(255, 255, 255, 1)')
    edge.addColorStop(1, 'rgba(255, 255, 255, 0)')
    context.globalCompositeOperation = 'destination-in'
    context.fillStyle = edge
    context.fillRect(0, 0, 64, 256)
  }
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

/**
 * Low-poly autonomous launch: white hull, navy stripe, small wheelhouse,
 * antenna and nav lights. The root group is fixed at the world origin and the
 * simulator turns the map around it; the visual child bobs on the water.
 */
export function createBoat(): BoatModel {
  const group = new THREE.Group()
  const visual = new THREE.Group()
  visual.scale.setScalar(MODEL_SCALE)
  group.add(visual)

  const hullMat = new THREE.MeshStandardMaterial({
    color: 0xeef3f7,
    metalness: 0.18,
    roughness: 0.42,
  })
  const deckMat = new THREE.MeshStandardMaterial({
    color: 0xb98352,
    metalness: 0.05,
    roughness: 0.75,
  })
  const navyMat = new THREE.MeshStandardMaterial({
    color: 0x1d3b57,
    metalness: 0.35,
    roughness: 0.4,
  })
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x0d2233,
    metalness: 0.85,
    roughness: 0.12,
  })
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x151b22,
    metalness: 0.55,
    roughness: 0.5,
  })
  const redMat = new THREE.MeshStandardMaterial({
    color: 0xff3b3b,
    emissive: 0xff1a1a,
    emissiveIntensity: 1.7,
  })
  const greenMat = new THREE.MeshStandardMaterial({
    color: 0x4dff9a,
    emissive: 0x1aff7a,
    emissiveIntensity: 1.7,
  })
  const whiteLight = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    emissive: 0xdff3ff,
    emissiveIntensity: 1.4,
  })

  // Hull plan: stern at +z, pointed bow at -z after the rotation below.
  const plan = new THREE.Shape()
  plan.moveTo(-0.86, -2.15)
  plan.lineTo(0.86, -2.15)
  plan.lineTo(0.98, 0.55)
  plan.lineTo(0.72, 1.6)
  plan.lineTo(0, 2.35)
  plan.lineTo(-0.72, 1.6)
  plan.lineTo(-0.98, 0.55)
  plan.closePath()

  const hullGeometry = new THREE.ExtrudeGeometry(plan, {
    depth: 0.86,
    bevelEnabled: false,
  })
  hullGeometry.rotateX(-Math.PI / 2)
  const hull = new THREE.Mesh(hullGeometry, hullMat)
  visual.add(hull)

  // Navy rubbing strake along both sides.
  for (const side of [-1, 1]) {
    const strake = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, 0.16, 3.5),
      navyMat,
    )
    strake.position.set(side * 0.93, 0.62, 0.05)
    visual.add(strake)
  }

  const deckGeometry = new THREE.ExtrudeGeometry(plan, {
    depth: 0.05,
    bevelEnabled: false,
  })
  deckGeometry.rotateX(-Math.PI / 2)
  const deck = new THREE.Mesh(deckGeometry, deckMat)
  deck.scale.set(0.9, 1, 0.92)
  deck.position.y = 0.86
  visual.add(deck)

  const cabin = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.78, 1.35), hullMat)
  cabin.position.set(0, 1.29, 0.35)
  visual.add(cabin)

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.09, 1.5), navyMat)
  roof.position.set(0, 1.72, 0.35)
  visual.add(roof)

  for (const side of [-1, 1]) {
    const window = new THREE.Mesh(
      new THREE.BoxGeometry(0.02, 0.3, 0.86),
      glassMat,
    )
    window.position.set(side * 0.475, 1.36, 0.25)
    visual.add(window)
  }

  const windscreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.78, 0.32, 0.04),
    glassMat,
  )
  windscreen.position.set(0, 1.38, -0.33)
  visual.add(windscreen)

  const consoleBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.62, 0.22, 0.36),
    darkMat,
  )
  consoleBox.position.set(0, 1.01, -0.55)
  visual.add(consoleBox)

  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.018, 0.026, 0.95, 8),
    darkMat,
  )
  antenna.position.set(0.3, 2.2, 0.75)
  visual.add(antenna)

  const antennaLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 10, 8),
    whiteLight,
  )
  antennaLight.position.set(0.3, 2.69, 0.75)
  visual.add(antennaLight)

  const port = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), redMat)
  port.position.set(-0.82, 1.0, -1.15)
  visual.add(port)

  const starboard = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), greenMat)
  starboard.position.set(0.82, 1.0, -1.15)
  visual.add(starboard)

  const outboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.46, 0.34),
    darkMat,
  )
  outboard.position.set(0, 0.82, 2.18)
  visual.add(outboard)

  const lowerUnit = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.08, 0.55, 8),
    darkMat,
  )
  lowerUnit.position.set(0, 0.4, 2.2)
  visual.add(lowerUnit)

  const foamTexture = createFoamTexture()
  const wash = new THREE.Mesh(
    new THREE.PlaneGeometry(2.1, 4.4),
    new THREE.MeshBasicMaterial({
      map: foamTexture,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
      color: 0xdff3ff,
    }),
  )
  wash.rotation.x = -Math.PI / 2
  wash.position.y = 0.03
  visual.add(wash)

  const wakeGeometry = new THREE.PlaneGeometry(1, 1)
  wakeGeometry.rotateX(-Math.PI / 2)
  wakeGeometry.translate(0, 0, 0.5)
  const wakeMaterial = new THREE.MeshBasicMaterial({
    map: foamTexture,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    color: 0xffffff,
  })
  const wakes: THREE.Mesh[] = []
  for (const side of [-1, 1]) {
    const wake = new THREE.Mesh(wakeGeometry, wakeMaterial)
    wake.position.set(side * 0.55, 0.03, 2.15)
    wake.rotation.y = side * 0.24
    visual.add(wake)
    wakes.push(wake)
  }
  const centreWake = new THREE.Mesh(wakeGeometry, wakeMaterial)
  centreWake.position.set(0, 0.028, 2.15)
  visual.add(centreWake)
  wakes.push(centreWake)

  let elapsed = 0
  let washOpacity = 0.22

  return {
    group,
    update(dt: number, speed: number): void {
      elapsed += dt
      const norm = THREE.MathUtils.clamp(speed / 14, 0, 1)
      const bob = Math.sin(elapsed * 1.6) * 0.045
      visual.position.y = bob + norm * 0.06
      visual.rotation.z = Math.sin(elapsed * 1.1) * 0.018
      visual.rotation.x = -0.025 - norm * 0.03 + Math.sin(elapsed * 1.9) * 0.012
      washOpacity = THREE.MathUtils.damp(washOpacity, 0.14 + norm * 0.2, 4, dt)
      ;(wash.material as THREE.MeshBasicMaterial).opacity = washOpacity

      const length = 1.5 + norm * 8
      for (const wake of wakes) {
        wake.scale.z = length
        wake.scale.x = 1.1 + norm * 1.3
      }
      wakeMaterial.opacity = norm * 0.8
    },
  }
}
