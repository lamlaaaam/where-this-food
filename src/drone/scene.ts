import * as THREE from 'three'

export interface CityData {
  origin: { lat: number; lng: number }
  /** [height, x1, z1, x2, z2, ...] in metres relative to origin. */
  buildings: Array<[number, ...number[]]>
  /** [width, x1, z1, x2, z2, ...] */
  roads: Array<[number, ...number[]]>
  parks: number[][]
  water: number[][]
}

export interface SingaporeScene {
  scene: THREE.Scene
  update(dt: number, elapsed: number): void
}

const CITY_URL = `${import.meta.env.BASE_URL}drone/singapore.json`
const WINDOW_TILE = 24
const METRES_PER_DEG_LAT = 110540
const METRES_PER_DEG_LNG = 111320

/** Fetches the baked OpenStreetMap extract. No API key, no runtime tile calls. */
export async function loadSingaporeData(): Promise<CityData | null> {
  try {
    const response = await fetch(CITY_URL)
    if (!response.ok) return null
    const data = (await response.json()) as CityData
    if (
      !data ||
      !Array.isArray(data.buildings) ||
      !Array.isArray(data.roads) ||
      !data.origin
    ) {
      return null
    }
    return data
  } catch {
    return null
  }
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeWindowTexture(): THREE.CanvasTexture {
  const rng = mulberry32(67067)
  const cols = 6
  const rows = 8
  const canvas = document.createElement('canvas')
  canvas.width = 128
  canvas.height = 128
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable')

  ctx.fillStyle = '#4a5d70'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  const cellW = canvas.width / cols
  const cellH = canvas.height / rows
  for (let row = 0; row < rows; row++) {
    for (let col = 0; col < cols; col++) {
      const lit = rng() > 0.9
      ctx.fillStyle = lit
        ? rng() > 0.45
          ? '#ffcf7a'
          : '#7fbfff'
        : '#405264'
      ctx.globalAlpha = lit ? 0.18 + rng() * 0.2 : 1
      ctx.fillRect(
        col * cellW + 2,
        row * cellH + 2,
        cellW - 4,
        cellH - 4,
      )
    }
  }
  ctx.globalAlpha = 1

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

function makeGroundTexture(): THREE.CanvasTexture {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas 2D is unavailable')

  ctx.fillStyle = '#111923'
  ctx.fillRect(0, 0, size, size)
  ctx.strokeStyle = '#1d2a38'
  ctx.lineWidth = 2
  for (let i = 0; i <= size; i += 32) {
    ctx.beginPath()
    ctx.moveTo(i, 0)
    ctx.lineTo(i, size)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(0, i)
    ctx.lineTo(size, i)
    ctx.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(60, 60)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

interface GeometryBuilder {
  positions: number[]
  normals: number[]
  uvs: number[]
  colors: number[]
}

function builder(): GeometryBuilder {
  return { positions: [], normals: [], uvs: [], colors: [] }
}

function pushVertex(
  target: GeometryBuilder,
  x: number,
  y: number,
  z: number,
  nx: number,
  ny: number,
  nz: number,
  u: number,
  v: number,
  color: THREE.Color,
): void {
  target.positions.push(x, y, z)
  target.normals.push(nx, ny, nz)
  target.uvs.push(u, v)
  target.colors.push(color.r, color.g, color.b)
}

function toGeometry(target: GeometryBuilder): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(target.positions, 3),
  )
  geometry.setAttribute(
    'normal',
    new THREE.Float32BufferAttribute(target.normals, 3),
  )
  if (target.uvs.length === target.positions.length / 3 * 2) {
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(target.uvs, 2))
  }
  geometry.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(target.colors, 3),
  )
  geometry.computeBoundingSphere()
  return geometry
}

function pointsFromFlat(flat: number[]): Array<[number, number]> {
  const points: Array<[number, number]> = []
  for (let i = 0; i + 1 < flat.length; i += 2) {
    points.push([flat[i], flat[i + 1]])
  }
  return points
}

function signedArea(points: Array<[number, number]>): number {
  let area = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i]
    const [x2, z2] = points[(i + 1) % points.length]
    area += x1 * z2 - x2 * z1
  }
  return area / 2
}

function toCcw(points: Array<[number, number]>): Array<[number, number]> {
  return signedArea(points) < 0 ? [...points].reverse() : points
}

function triangulate(points: Array<[number, number]>): number[][] {
  try {
    return THREE.ShapeUtils.triangulateShape(
      points.map(([x, z]) => new THREE.Vector2(x, z)),
      [],
    )
  } catch {
    return []
  }
}

function addFlatPolygons(
  target: GeometryBuilder,
  polygons: number[][],
  y: number,
  colorFor: (index: number) => THREE.Color,
  uvScale = 0,
): void {
  polygons.forEach((flat, index) => {
    const points = toCcw(pointsFromFlat(flat))
    if (points.length < 3) return
    const triangles = triangulate(points)
    if (!triangles.length) return
    const color = colorFor(index)
    for (const triangle of triangles) {
      for (const vertexIndex of triangle) {
        const [x, z] = points[vertexIndex]
        pushVertex(
          target,
          x,
          y,
          z,
          0,
          1,
          0,
          uvScale ? x / uvScale : 0,
          uvScale ? z / uvScale : 0,
          color,
        )
      }
    }
  })
}

function addBuildingSides(
  target: GeometryBuilder,
  points: Array<[number, number]>,
  height: number,
  color: THREE.Color,
): void {
  const light = new THREE.Vector3(-0.55, 0.7, 0.45).normalize()
  let perimeter = 0
  for (let i = 0; i < points.length; i++) {
    const [x1, z1] = points[i]
    const [x2, z2] = points[(i + 1) % points.length]
    const dx = x2 - x1
    const dz = z2 - z1
    const length = Math.hypot(dx, dz)
    if (length < 0.05) continue

    const nx = dz / length
    const nz = -dx / length
    const u0 = perimeter / WINDOW_TILE
    const u1 = (perimeter + length) / WINDOW_TILE
    const v1 = height / WINDOW_TILE
    const shade = 0.62 + 0.38 * Math.max(0, nx * light.x + nz * light.z)
    const bottom = color.clone().multiplyScalar(shade * 0.78)
    const top = color.clone().multiplyScalar(shade * 1.12)

    pushVertex(target, x1, 0, z1, nx, 0, nz, u0, 0, bottom)
    pushVertex(target, x1, height, z1, nx, 0, nz, u0, v1, top)
    pushVertex(target, x2, height, z2, nx, 0, nz, u1, v1, top)

    pushVertex(target, x1, 0, z1, nx, 0, nz, u0, 0, bottom)
    pushVertex(target, x2, height, z2, nx, 0, nz, u1, v1, top)
    pushVertex(target, x2, 0, z2, nx, 0, nz, u1, 0, bottom)

    perimeter += length
  }
}

function addBuildingRoof(
  target: GeometryBuilder,
  points: Array<[number, number]>,
  height: number,
  color: THREE.Color,
): void {
  const triangles = triangulate(points)
  for (const triangle of triangles) {
    for (const vertexIndex of triangle) {
      const [x, z] = points[vertexIndex]
      pushVertex(target, x, height + 0.15, z, 0, 1, 0, 0, 0, color)
    }
  }
}

function addRoads(target: GeometryBuilder, roads: Array<[number, ...number[]]>): void {
  roads.forEach((road) => {
    const width = road[0]
    const points = pointsFromFlat(road.slice(1))
    if (points.length < 2) return

    let color: THREE.Color
    if (width >= 15) color = new THREE.Color(0x6b5732)
    else if (width >= 10) color = new THREE.Color(0x5e5438)
    else if (width >= 7) color = new THREE.Color(0x2f4a63)
    else if (width >= 5) color = new THREE.Color(0x1f3448)
    else color = new THREE.Color(0x16283a)

    const half = (width * 0.55) / 2
    const y = width >= 10 ? 0.2 : 0.14

    for (let i = 0; i < points.length - 1; i++) {
      const [x1, z1] = points[i]
      const [x2, z2] = points[i + 1]
      const dx = x2 - x1
      const dz = z2 - z1
      const length = Math.hypot(dx, dz)
      if (length < 0.1) continue

      const nx = (-dz / length) * half
      const nz = (dx / length) * half

      const ax = x1 + nx
      const az = z1 + nz
      const bx = x1 - nx
      const bz = z1 - nz
      const cx = x2 - nx
      const cz = z2 - nz
      const dx2 = x2 + nx
      const dz2 = z2 + nz

      pushVertex(target, ax, y, az, 0, 1, 0, 0, 0, color)
      pushVertex(target, bx, y, bz, 0, 1, 0, 0, 0, color)
      pushVertex(target, cx, y, cz, 0, 1, 0, 0, 0, color)

      pushVertex(target, ax, y, az, 0, 1, 0, 0, 0, color)
      pushVertex(target, cx, y, cz, 0, 1, 0, 0, 0, color)
      pushVertex(target, dx2, y, dz2, 0, 1, 0, 0, 0, color)
    }
  })
}

function cylinderBetween(
  a: THREE.Vector3,
  b: THREE.Vector3,
  radius: number,
  material: THREE.Material,
): THREE.Mesh {
  const direction = new THREE.Vector3().subVectors(b, a)
  const length = direction.length()
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 8)
  const mesh = new THREE.Mesh(geometry, material)
  mesh.position.copy(a).addScaledVector(direction, 0.5)
  mesh.quaternion.setFromUnitVectors(
    new THREE.Vector3(0, 1, 0),
    direction.clone().normalize(),
  )
  return mesh
}

function addSky(scene: THREE.Scene): void {
  const skyGeometry = new THREE.SphereGeometry(3200, 32, 16)
  const skyMaterial = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color('#061226') },
      bottomColor: { value: new THREE.Color('#b96234') },
    },
    vertexShader: `
      varying vec3 vWorldPosition;
      void main() {
        vec4 world = modelMatrix * vec4(position, 1.0);
        vWorldPosition = world.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 topColor;
      uniform vec3 bottomColor;
      varying vec3 vWorldPosition;
      void main() {
        float h = normalize(vWorldPosition).y;
        float t = smoothstep(-0.08, 0.62, h);
        gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
      }
    `,
  })
  scene.add(new THREE.Mesh(skyGeometry, skyMaterial))

  const rng = mulberry32(1965)
  const starPositions: number[] = []
  for (let i = 0; i < 700; i++) {
    const theta = rng() * Math.PI * 2
    const phi = Math.acos(0.15 + rng() * 0.8)
    const radius = 2600
    starPositions.push(
      Math.sin(phi) * Math.cos(theta) * radius,
      Math.cos(phi) * radius,
      Math.sin(phi) * Math.sin(theta) * radius,
    )
  }
  const starGeometry = new THREE.BufferGeometry()
  starGeometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(starPositions, 3),
  )
  scene.add(
    new THREE.Points(
      starGeometry,
      new THREE.PointsMaterial({
        color: 0x9fc7ff,
        size: 2,
        sizeAttenuation: false,
        transparent: true,
        opacity: 0.65,
        depthWrite: false,
      }),
    ),
  )
}

function addMbsSkyPark(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): void {
  const [x1, z1] = project(1.28267, 103.86018)
  const [x3, z3] = project(1.28447, 103.86097)
  const midX = (x1 + x3) / 2
  const midZ = (z1 + z3) / 2
  const dx = x3 - x1
  const dz = z3 - z1
  const length = Math.hypot(dx, dz) + 72
  const angle = Math.atan2(-dz, dx)

  const material = new THREE.MeshStandardMaterial({
    color: 0x9fb6cb,
    metalness: 0.55,
    roughness: 0.28,
    emissive: 0x1a3550,
    emissiveIntensity: 0.7,
  })
  const skyPark = new THREE.Mesh(
    new THREE.BoxGeometry(length, 7, 30),
    material,
  )
  skyPark.position.set(midX, 197, midZ)
  skyPark.rotation.y = angle
  scene.add(skyPark)

  const poolGroup = new THREE.Group()
  poolGroup.position.set(midX, 201.5, midZ)
  poolGroup.rotation.y = angle
  const pool = new THREE.Mesh(
    new THREE.PlaneGeometry(length - 30, 21),
    new THREE.MeshStandardMaterial({
      color: 0x1f9bd6,
      emissive: 0x0a6d9c,
      emissiveIntensity: 1.6,
      roughness: 0.08,
      metalness: 0.35,
    }),
  )
  pool.rotation.x = -Math.PI / 2
  poolGroup.add(pool)
  scene.add(poolGroup)

  const lightMaterial = new THREE.MeshBasicMaterial({ color: 0xffc56b })
  const strip = new THREE.Mesh(
    new THREE.BoxGeometry(length - 12, 0.5, 1.2),
    lightMaterial,
  )
  strip.position.set(midX, 201.2, midZ + 14)
  strip.rotation.y = angle
  scene.add(strip)
}

function addFlyer(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): { wheel: THREE.Group } {
  const [x, z] = project(1.2894, 103.8631)
  const group = new THREE.Group()
  group.position.set(x, 0, z)
  group.rotation.y = 0.42

  const steel = new THREE.MeshStandardMaterial({
    color: 0xc4d2df,
    metalness: 0.8,
    roughness: 0.24,
    emissive: 0x25405a,
    emissiveIntensity: 0.6,
  })
  const glow = new THREE.MeshBasicMaterial({ color: 0xffd38a })
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(34, 12, 26),
    new THREE.MeshStandardMaterial({
      color: 0x24313e,
      metalness: 0.3,
      roughness: 0.7,
    }),
  )
  base.position.y = 6
  group.add(base)

  const wheel = new THREE.Group()
  wheel.position.y = 82
  const rim = new THREE.Mesh(new THREE.TorusGeometry(52, 2.2, 8, 64), steel)
  wheel.add(rim)
  const inner = new THREE.Mesh(new THREE.TorusGeometry(43, 0.7, 6, 48), steel)
  wheel.add(inner)

  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2
    const spoke = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 52, 0.45),
      steel,
    )
    spoke.position.set(0, 26, 0)
    spoke.rotation.z = angle
    wheel.add(spoke)

    const capsule = new THREE.Mesh(
      new THREE.BoxGeometry(3.2, 4, 3.2),
      steel,
    )
    capsule.position.set(Math.cos(angle) * 52, Math.sin(angle) * 52, 0)
    capsule.rotation.z = angle
    wheel.add(capsule)
  }

  const hub = new THREE.Mesh(new THREE.SphereGeometry(4, 12, 10), steel)
  wheel.add(hub)
  group.add(wheel)

  group.add(
    cylinderBetween(
      new THREE.Vector3(-28, 10, 0),
      new THREE.Vector3(0, 80, 0),
      1.5,
      steel,
    ),
    cylinderBetween(
      new THREE.Vector3(28, 10, 0),
      new THREE.Vector3(0, 80, 0),
      1.5,
      steel,
    ),
  )

  for (let i = 0; i < 18; i++) {
    const angle = (i / 18) * Math.PI * 2
    const light = new THREE.Mesh(
      new THREE.SphereGeometry(0.8, 6, 6),
      glow,
    )
    light.position.set(Math.cos(angle) * 52, 82 + Math.sin(angle) * 52, 0)
    group.add(light)
  }

  scene.add(group)
  return { wheel }
}

function addEsplanade(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): void {
  const shell = new THREE.MeshStandardMaterial({
    color: 0xb7c8d8,
    metalness: 0.72,
    roughness: 0.22,
    flatShading: true,
    emissive: 0x1d3348,
    emissiveIntensity: 0.6,
  })
  const spikeMaterial = new THREE.MeshStandardMaterial({
    color: 0xd2e0ec,
    metalness: 0.7,
    roughness: 0.26,
  })

  const addDome = (lat: number, lng: number, radius: number): void => {
    const [x, z] = project(lat, lng)
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(radius + 2, radius + 3, 7, 24),
      new THREE.MeshStandardMaterial({
        color: 0x23313e,
        roughness: 0.8,
        metalness: 0.2,
      }),
    )
    base.position.set(x, 3.5, z)
    scene.add(base)

    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(
        radius,
        20,
        14,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2,
      ),
      shell,
    )
    dome.scale.y = 0.78
    dome.position.set(x, 7, z)
    scene.add(dome)

    const rng = mulberry32(Math.round(radius * 137))
    for (let i = 0; i < 34; i++) {
      const theta = rng() * Math.PI * 2
      const phi = 0.18 + rng() * 1.05
      const normal = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta),
        Math.cos(phi) * 0.78,
        Math.sin(phi) * Math.sin(theta),
      ).normalize()
      const spike = new THREE.Mesh(
        new THREE.ConeGeometry(0.5, 2.6, 5),
        spikeMaterial,
      )
      spike.position.set(
        x + normal.x * radius,
        7 + normal.y * radius,
        z + normal.z * radius,
      )
      spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), normal)
      scene.add(spike)
    }
  }

  addDome(1.2894, 103.8552, 22)
  addDome(1.2902, 103.8556, 24)
}

function addSupertrees(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): THREE.MeshStandardMaterial[] {
  const [cx, cz] = project(1.2815, 103.8636)
  const offsets: Array<[number, number, number]> = [
    [-78, -18, 38],
    [-48, 44, 31],
    [-14, -48, 44],
    [18, 12, 52],
    [52, -30, 34],
    [76, 38, 41],
    [-66, 70, 29],
    [34, 76, 36],
    [2, 2, 48],
  ]
  const trunkMaterial = new THREE.MeshStandardMaterial({
    color: 0x2c3a44,
    roughness: 0.85,
    metalness: 0.1,
  })
  const canopies: THREE.MeshStandardMaterial[] = []
  offsets.forEach(([ox, oz, height], index) => {
    const x = cx + ox
    const z = cz + oz
    const radius = 8 + (index % 4) * 1.6
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 2.2, height, 8),
      trunkMaterial,
    )
    trunk.position.set(x, height / 2, z)
    scene.add(trunk)

    const canopyMaterial = new THREE.MeshStandardMaterial({
      color: index % 2 === 0 ? 0xa13ab8 : 0x2fc49c,
      emissive: index % 2 === 0 ? 0x6b147e : 0x0e7a62,
      emissiveIntensity: 1.1,
      roughness: 0.45,
      metalness: 0.2,
    })
    canopies.push(canopyMaterial)
    const canopy = new THREE.Mesh(
      new THREE.CylinderGeometry(radius, radius * 0.28, 11, 10, 1, true),
      canopyMaterial,
    )
    canopy.position.set(x, height + 5.5, z)
    scene.add(canopy)

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.92, 0.7, 6, 24),
      canopyMaterial,
    )
    ring.rotation.x = Math.PI / 2
    ring.position.set(x, height + 8.5, z)
    scene.add(ring)
  })
  return canopies
}

function addMerlion(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): void {
  const [x, z] = project(1.2868, 103.8545)
  const material = new THREE.MeshStandardMaterial({
    color: 0xf0f6fb,
    metalness: 0.15,
    roughness: 0.5,
    emissive: 0x1b3346,
    emissiveIntensity: 0.4,
  })
  const group = new THREE.Group()
  group.position.set(x, 0, z)
  group.rotation.y = Math.PI
  group.scale.setScalar(1.35)

  const body = new THREE.Mesh(new THREE.ConeGeometry(7, 18, 8), material)
  body.position.y = 9
  const head = new THREE.Mesh(new THREE.SphereGeometry(4.8, 12, 10), material)
  head.position.set(0, 19, -1)
  const mane = new THREE.Mesh(
    new THREE.TorusGeometry(3.9, 1.1, 6, 14),
    material,
  )
  mane.position.set(0, 19, -1)
  mane.rotation.x = Math.PI / 2
  const jet = cylinderBetween(
    new THREE.Vector3(0, 18, 3),
    new THREE.Vector3(0, 12, 18),
    0.7,
    new THREE.MeshStandardMaterial({
      color: 0x8fd8ff,
      emissive: 0x2f9fd0,
      emissiveIntensity: 1.4,
      transparent: true,
      opacity: 0.65,
    }),
  )
  group.add(body, head, mane, jet)
  scene.add(group)
}

function addArtScience(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): void {
  const [x, z] = project(1.2863, 103.8592)
  const material = new THREE.MeshStandardMaterial({
    color: 0xe8eef4,
    metalness: 0.2,
    roughness: 0.35,
    emissive: 0x1f3d56,
    emissiveIntensity: 0.6,
  })
  const group = new THREE.Group()
  group.position.set(x, 0, z)

  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(8, 10, 10, 16),
    material,
  )
  core.position.y = 5
  group.add(core)

  for (let i = 0; i < 10; i++) {
    const angle = (i / 10) * Math.PI * 2
    const petal = new THREE.Mesh(
      new THREE.SphereGeometry(1, 10, 7),
      material,
    )
    petal.scale.set(5.5, 1.8, 15)
    petal.position.set(Math.cos(angle) * 13, 9, Math.sin(angle) * 13)
    petal.rotation.y = -angle
    petal.rotation.z = 0.28
    group.add(petal)
  }
  scene.add(group)
}

function addGardensDomes(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): void {
  const glass = new THREE.MeshStandardMaterial({
    color: 0x9fd8ff,
    metalness: 0.35,
    roughness: 0.12,
    transparent: true,
    opacity: 0.4,
    side: THREE.DoubleSide,
    emissive: 0x1c5a7a,
    emissiveIntensity: 0.8,
  })
  const addDome = (lat: number, lng: number, radius: number): void => {
    const [x, z] = project(lat, lng)
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(
        radius,
        24,
        14,
        0,
        Math.PI * 2,
        0,
        Math.PI / 2,
      ),
      glass,
    )
    dome.scale.y = 0.62
    dome.position.set(x, 0, z)
    scene.add(dome)

    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.98, 0.5, 6, 32),
      new THREE.MeshBasicMaterial({ color: 0x7fd4ff }),
    )
    ring.rotation.x = Math.PI / 2
    ring.position.set(x, 0.4, z)
    scene.add(ring)
  }
  addDome(1.2835, 103.8654, 38)
  addDome(1.2841, 103.8669, 27)
}

function addHelixBridge(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): void {
  const [ax, az] = project(1.2865, 103.8602)
  const [bx, bz] = project(1.2888, 103.8604)
  const dx = bx - ax
  const dz = bz - az
  const length = Math.hypot(dx, dz)
  const px = -dz / length
  const pz = dx / length
  const steel = new THREE.MeshStandardMaterial({
    color: 0xd7e3ee,
    metalness: 0.82,
    roughness: 0.24,
    emissive: 0x24445f,
    emissiveIntensity: 0.7,
  })

  const deck = new THREE.Mesh(
    new THREE.BoxGeometry(length, 0.8, 7),
    new THREE.MeshStandardMaterial({
      color: 0x324352,
      metalness: 0.4,
      roughness: 0.6,
    }),
  )
  deck.position.set((ax + bx) / 2, 6, (az + bz) / 2)
  deck.rotation.y = Math.atan2(-dz, dx)
  scene.add(deck)

  for (const phase of [0, Math.PI]) {
    const points: THREE.Vector3[] = []
    for (let i = 0; i <= 90; i++) {
      const t = i / 90
      const angle = t * Math.PI * 5 + phase
      const baseX = ax + dx * t
      const baseZ = az + dz * t
      const lift = 6 + Math.sin(t * Math.PI) * 5
      points.push(
        new THREE.Vector3(
          baseX + px * Math.cos(angle) * 3.4,
          lift + Math.sin(angle) * 3.4,
          baseZ + pz * Math.cos(angle) * 3.4,
        ),
      )
    }
    const curve = new THREE.CatmullRomCurve3(points)
    scene.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(curve, 120, 0.55, 6, false),
        steel,
      ),
    )
  }
}

function addBoats(
  scene: THREE.Scene,
  project: (lat: number, lng: number) => [number, number],
): THREE.Group[] {
  const boats: THREE.Group[] = []
  const hullMaterial = new THREE.MeshStandardMaterial({
    color: 0x1b2836,
    metalness: 0.4,
    roughness: 0.6,
  })
  const cabinMaterial = new THREE.MeshStandardMaterial({
    color: 0xffe6a8,
    emissive: 0xffcf6b,
    emissiveIntensity: 1.5,
  })
  const spots: Array<[number, number, number]> = [
    [1.2788, 103.8572, 0.4],
    [1.2804, 103.8588, 1.2],
    [1.2822, 103.8564, 2.1],
    [1.2840, 103.8575, 0.8],
    [1.2860, 103.8570, 2.8],
    [1.2774, 103.8584, 1.6],
  ]
  spots.forEach(([lat, lng, rotation]) => {
    const [x, z] = project(lat, lng)
    const boat = new THREE.Group()
    const hull = new THREE.Mesh(new THREE.BoxGeometry(14, 3, 6), hullMaterial)
    const cabin = new THREE.Mesh(
      new THREE.BoxGeometry(6, 4, 4),
      cabinMaterial,
    )
    cabin.position.set(0, 3, 0)
    boat.add(hull, cabin)
    boat.position.set(x, 0.7, z)
    boat.rotation.y = rotation
    scene.add(boat)
    boats.push(boat)
  })
  return boats
}

function addFallbackCity(scene: THREE.Scene): void {
  const material = new THREE.MeshStandardMaterial({
    color: 0x53677a,
    metalness: 0.3,
    roughness: 0.65,
    emissive: 0x142434,
    emissiveIntensity: 0.4,
  })
  const rng = mulberry32(1234)
  for (let i = 0; i < 60; i++) {
    const height = 18 + rng() * 120
    const building = new THREE.Mesh(
      new THREE.BoxGeometry(12 + rng() * 20, height, 12 + rng() * 20),
      material,
    )
    building.position.set(
      -700 + rng() * 1400,
      height / 2,
      -900 + rng() * 1200,
    )
    scene.add(building)
  }
}

export function createSingaporeScene(data: CityData | null): SingaporeScene {
  const scene = new THREE.Scene()
  scene.fog = new THREE.Fog(0x101a28, 450, 2600)

  addSky(scene)

  const hemisphere = new THREE.HemisphereLight(0x9ecbff, 0x0b1119, 1.5)
  const sun = new THREE.DirectionalLight(0xffb36b, 2.2)
  sun.position.set(-620, 380, 260)
  const fill = new THREE.DirectionalLight(0x4d7cff, 0.9)
  fill.position.set(520, 220, -380)
  const moon = new THREE.DirectionalLight(0x9fd8ff, 1.1)
  moon.position.set(180, 260, 700)
  scene.add(hemisphere, sun, fill, moon)

  const mbsGlow = new THREE.PointLight(0xffc56b, 2.4, 520, 1.7)
  mbsGlow.position.set(300, 190, -300)
  const cbdGlow = new THREE.PointLight(0x6fa8ff, 2.2, 620, 1.8)
  cbdGlow.position.set(-520, 150, -300)
  const bayGlow = new THREE.PointLight(0x2f9fd0, 1.8, 700, 1.8)
  bayGlow.position.set(0, 45, -160)
  scene.add(mbsGlow, cbdGlow, bayGlow)

  const groundTexture = makeGroundTexture()
  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(7000, 7000),
    new THREE.MeshStandardMaterial({
      map: groundTexture,
      color: 0x7a8798,
      roughness: 0.98,
      metalness: 0.02,
    }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.5
  scene.add(ground)

  const waterBuilder = builder()
  const parkBuilder = builder()
  const roadBuilder = builder()
  const sideBuilder = builder()
  const roofBuilder = builder()

  if (data) {
    const { origin } = data
    const mPerLng = METRES_PER_DEG_LNG * Math.cos((origin.lat * Math.PI) / 180)
    const project = (lat: number, lng: number): [number, number] => [
      (lng - origin.lng) * mPerLng,
      -(lat - origin.lat) * METRES_PER_DEG_LAT,
    ]

    addFlatPolygons(
      waterBuilder,
      data.water ?? [],
      0.06,
      () => new THREE.Color(0x0b2a44),
      90,
    )
    addFlatPolygons(
      parkBuilder,
      data.parks ?? [],
      0.09,
      (index) =>
        new THREE.Color(index % 3 === 0 ? 0x1b4a32 : 0x123b2a),
      60,
    )
    addRoads(roadBuilder, data.roads ?? [])

    data.buildings.forEach((building, index) => {
      const [height, ...flat] = building
      const points = toCcw(pointsFromFlat(flat))
      if (points.length < 3) return
      const rng = mulberry32(
        Math.round(Math.abs(points[0][0] * 17 + points[0][1] * 31 + height)),
      )
      const palette = [0x91a8bf, 0x7e94ab, 0xa4b8cb, 0x6f859b, 0x98adc0]
      const color = new THREE.Color(palette[index % palette.length])
      color.offsetHSL((rng() - 0.5) * 0.04, 0, (rng() - 0.5) * 0.12)
      if (height > 150) color.offsetHSL(0, 0.04, 0.08)
      addBuildingSides(sideBuilder, points, height, color)

      const roofColor = new THREE.Color(0x1a2430)
      roofColor.offsetHSL(0, 0, (rng() - 0.5) * 0.05)
      addBuildingRoof(roofBuilder, points, height, roofColor)
    })

    addMbsSkyPark(scene, project)
    const flyer = addFlyer(scene, project)
    addEsplanade(scene, project)
    const supertreeMaterials = addSupertrees(scene, project)
    addMerlion(scene, project)
    addArtScience(scene, project)
    addGardensDomes(scene, project)
    addHelixBridge(scene, project)
    const boats = addBoats(scene, project)

    const waterUniforms = {
      uTime: { value: 0 },
      uDeep: { value: new THREE.Color(0x061a2e) },
      uShallow: { value: new THREE.Color(0x0a3550) },
      uSky: { value: new THREE.Color(0x6a7a8a) },
    }
    const waterMesh = new THREE.Mesh(
      toGeometry(waterBuilder),
      new THREE.ShaderMaterial({
        uniforms: waterUniforms,
        vertexShader: `
          varying vec3 vWorldPosition;
          varying vec3 vNormal;
          void main() {
            vec4 world = modelMatrix * vec4(position, 1.0);
            vWorldPosition = world.xyz;
            vNormal = normalize(mat3(modelMatrix) * normal);
            gl_Position = projectionMatrix * viewMatrix * world;
          }
        `,
        fragmentShader: `
          uniform float uTime;
          uniform vec3 uDeep;
          uniform vec3 uShallow;
          uniform vec3 uSky;
          varying vec3 vWorldPosition;
          varying vec3 vNormal;
          void main() {
            vec3 viewDir = normalize(cameraPosition - vWorldPosition);
            float fresnel = pow(1.0 - max(0.0, dot(viewDir, normalize(vNormal))), 2.4);
            vec2 p = vWorldPosition.xz * 0.02;
            float wave = sin(p.x * 1.3 + uTime * 0.5) * 0.5
              + sin(p.y * 1.7 - uTime * 0.4) * 0.5;
            vec3 col = mix(uDeep, uShallow, 0.42 + wave * 0.06);
            col = mix(col, uSky, fresnel * 0.38);
            col += vec3(0.08, 0.18, 0.26) * (wave * 0.5 + 0.5) * 0.08;
            gl_FragColor = vec4(col, 1.0);
          }
        `,
        side: THREE.DoubleSide,
      }),
    )
    scene.add(waterMesh)

    scene.add(
      new THREE.Mesh(
        toGeometry(parkBuilder),
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.95,
          metalness: 0.02,
          side: THREE.DoubleSide,
        }),
      ),
    )

    scene.add(
      new THREE.Mesh(
        toGeometry(roadBuilder),
        new THREE.MeshBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.5,
          depthWrite: false,
          toneMapped: false,
          side: THREE.DoubleSide,
        }),
      ),
    )

    const windowTexture = makeWindowTexture()
    scene.add(
      new THREE.Mesh(
        toGeometry(sideBuilder),
        new THREE.MeshStandardMaterial({
          map: windowTexture,
          emissiveMap: windowTexture,
          emissive: 0xffffff,
          emissiveIntensity: 0.14,
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.74,
          metalness: 0.16,
        }),
      ),
    )

    scene.add(
      new THREE.Mesh(
        toGeometry(roofBuilder),
        new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.9,
          metalness: 0.1,
        }),
      ),
    )

    return {
      scene,
      update(dt: number, elapsed: number): void {
        waterUniforms.uTime.value = elapsed
        flyer.wheel.rotation.z -= dt * 0.09
        for (let i = 0; i < supertreeMaterials.length; i++) {
          supertreeMaterials[i].emissiveIntensity =
            0.85 + Math.sin(elapsed * 1.5 + i * 0.7) * 0.35
        }
        for (let i = 0; i < boats.length; i++) {
          boats[i].position.y = 0.7 + Math.sin(elapsed * 1.2 + i) * 0.15
          boats[i].rotation.z = Math.sin(elapsed * 0.9 + i) * 0.02
        }
      },
    }
  }

  addFallbackCity(scene)
  return {
    scene,
    update(): void {
      // Fallback scene is static.
    },
  }
}
