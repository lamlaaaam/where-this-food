export interface BuildingCollider {
  /** Tallest building top containing the point, or 0 for open ground. */
  heightAt(x: number, z: number): number
  /** Lowest building base containing the point, or 0 for open ground. */
  baseAt(x: number, z: number): number
  /** True when the point sits inside a building volume at this altitude. */
  isSolidAt(x: number, z: number, y: number): boolean
}

export interface WaterCollider {
  /** True when the point sits inside a baked OSM water polygon. */
  isWater(x: number, z: number): boolean
}

interface CityData {
  buildings: number[][]
}

const CELL_SIZE = 40

/**
 * Spatial index over the baked OSM building footprints. The same world-space
 * data that shaped the city is used to keep the drone from flying through it.
 * Buildings are stored as `[height, x1, z1, x2, z2, ...]`.
 */
export function createBuildingCollider(data: CityData): BuildingCollider {
  const cells = new Map<string, number[]>()
  const bounds: Array<[number, number, number, number]> = []
  const buildings = data.buildings

  for (let i = 0; i < buildings.length; i++) {
    const flat = buildings[i]
    if (!flat || flat.length < 7) continue

    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (let p = 1; p < flat.length; p += 2) {
      const x = flat[p]
      const z = flat[p + 1]
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }
    bounds[i] = [minX, maxX, minZ, maxZ]

    const x0 = Math.floor(minX / CELL_SIZE)
    const x1 = Math.floor(maxX / CELL_SIZE)
    const z0 = Math.floor(minZ / CELL_SIZE)
    const z1 = Math.floor(maxZ / CELL_SIZE)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx}:${cz}`
        let bucket = cells.get(key)
        if (!bucket) {
          bucket = []
          cells.set(key, bucket)
        }
        bucket.push(i)
      }
    }
  }

  const heightAt = (x: number, z: number): number => {
    const bucket = cells.get(
      `${Math.floor(x / CELL_SIZE)}:${Math.floor(z / CELL_SIZE)}`,
    )
    if (!bucket) return 0

    let height = 0
    for (const index of bucket) {
      const flat = buildings[index]
      if (flat[0] <= height) continue
      const [minX, maxX, minZ, maxZ] = bounds[index]
      if (x < minX || x > maxX || z < minZ || z > maxZ) continue
      if (flat[0] > height && pointInPolygon(x, z, flat)) {
        height = flat[0]
      }
    }
    return height
  }

  return {
    heightAt,
    baseAt: (x, z) => (heightAt(x, z) > 0 ? 0 : 0),
    isSolidAt: (x, z, y) => y >= 0 && y < heightAt(x, z),
  }
}

function pointInPolygon(
  x: number,
  z: number,
  flat: number[],
  offset = 1,
): boolean {
  let inside = false
  const count = (flat.length - offset) / 2
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = flat[offset + i * 2]
    const zi = flat[offset + i * 2 + 1]
    const xj = flat[offset + j * 2]
    const zj = flat[offset + j * 2 + 1]
    if (
      (zi > z) !== (zj > z) &&
      x < ((xj - xi) * (z - zi)) / (zj - zi) + xi
    ) {
      inside = !inside
    }
  }
  return inside
}

export interface FeatureGeometry {
  type: string
  coordinates?: unknown
}

export interface FeatureLike {
  geometry: FeatureGeometry | null
  properties: Record<string, unknown> | null
}

interface WorldPolygon {
  minHeight: number
  maxHeight: number
  outer: number[]
  holes: number[][]
  minX: number
  maxX: number
  minZ: number
  maxZ: number
}

/**
 * Builds a collider from the same vector-tile building features MapLibre
 * renders. Baked OSM data drifts from the tiles (missing buildings, different
 * heights), so the rendered tiles are the only reliable source of truth.
 */
export function createFeatureCollider(
  features: FeatureLike[],
  project: (lng: number, lat: number) => [number, number],
): BuildingCollider {
  const polygons: WorldPolygon[] = []

  const projectRing = (ring: number[][]): number[] => {
    const flat: number[] = []
    for (const position of ring) {
      if (!Array.isArray(position) || position.length < 2) continue
      const [x, z] = project(position[0], position[1])
      flat.push(x, z)
    }
    return flat
  }

  for (const feature of features) {
    const properties = feature.properties
    if (!properties || properties.hide_3d) continue
    const maxHeight = Number(properties.render_height)
    if (!Number.isFinite(maxHeight) || maxHeight <= 0) continue
    const minHeight = Math.max(0, Number(properties.render_min_height) || 0)
    if (minHeight >= maxHeight) continue

    const geometry = feature.geometry
    if (!geometry) continue
    const raw =
      geometry.type === 'Polygon'
        ? [geometry.coordinates]
        : geometry.type === 'MultiPolygon'
          ? geometry.coordinates
          : null
    if (!Array.isArray(raw)) continue

    for (const rings of raw as number[][][][]) {
      if (!Array.isArray(rings) || rings.length === 0) continue
      const outer = projectRing(rings[0])
      if (outer.length < 6) continue

      const holes = rings
        .slice(1)
        .map((ring) => projectRing(ring))
        .filter((ring) => ring.length >= 6)

      let minX = Infinity
      let maxX = -Infinity
      let minZ = Infinity
      let maxZ = -Infinity
      for (let i = 0; i < outer.length; i += 2) {
        const x = outer[i]
        const z = outer[i + 1]
        if (x < minX) minX = x
        if (x > maxX) maxX = x
        if (z < minZ) minZ = z
        if (z > maxZ) maxZ = z
      }

      polygons.push({
        minHeight,
        maxHeight,
        outer,
        holes,
        minX,
        maxX,
        minZ,
        maxZ,
      })
    }
  }

  const cells = new Map<string, WorldPolygon[]>()
  for (const polygon of polygons) {
    const x0 = Math.floor(polygon.minX / CELL_SIZE)
    const x1 = Math.floor(polygon.maxX / CELL_SIZE)
    const z0 = Math.floor(polygon.minZ / CELL_SIZE)
    const z1 = Math.floor(polygon.maxZ / CELL_SIZE)
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx}:${cz}`
        let bucket = cells.get(key)
        if (!bucket) {
          bucket = []
          cells.set(key, bucket)
        }
        bucket.push(polygon)
      }
    }
  }

  const bucketAt = (x: number, z: number): WorldPolygon[] | undefined =>
    cells.get(`${Math.floor(x / CELL_SIZE)}:${Math.floor(z / CELL_SIZE)}`)

  const contains = (polygon: WorldPolygon, x: number, z: number): boolean => {
    if (
      x < polygon.minX ||
      x > polygon.maxX ||
      z < polygon.minZ ||
      z > polygon.maxZ
    ) {
      return false
    }
    if (!pointInPolygon(x, z, polygon.outer, 0)) return false
    for (const hole of polygon.holes) {
      if (pointInPolygon(x, z, hole, 0)) return false
    }
    return true
  }

  return {
    heightAt(x: number, z: number): number {
      const bucket = bucketAt(x, z)
      if (!bucket) return 0
      let height = 0
      for (const polygon of bucket) {
        if (polygon.maxHeight > height && contains(polygon, x, z)) {
          height = polygon.maxHeight
        }
      }
      return height
    },
    baseAt(x: number, z: number): number {
      const bucket = bucketAt(x, z)
      if (!bucket) return 0
      let base = Infinity
      for (const polygon of bucket) {
        if (polygon.minHeight < base && contains(polygon, x, z)) {
          base = polygon.minHeight
        }
      }
      return Number.isFinite(base) ? base : 0
    },
    isSolidAt(x: number, z: number, y: number): boolean {
      const bucket = bucketAt(x, z)
      if (!bucket) return false
      for (const polygon of bucket) {
        if (
          y >= polygon.minHeight &&
          y < polygon.maxHeight &&
          contains(polygon, x, z)
        ) {
          return true
        }
      }
      return false
    },
  }
}

/**
 * Water polygons from the same baked OSM data. Used to keep the dog on land
 * and the boat on the water.
 */
export function createWaterCollider(data: { water: number[][] }): WaterCollider {
  const entries = data.water.map((flat) => {
    let minX = Infinity
    let maxX = -Infinity
    let minZ = Infinity
    let maxZ = -Infinity
    for (let i = 0; i < flat.length; i += 2) {
      const x = flat[i]
      const z = flat[i + 1]
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (z < minZ) minZ = z
      if (z > maxZ) maxZ = z
    }
    return { flat, minX, maxX, minZ, maxZ }
  })
  return {
    isWater(x: number, z: number): boolean {
      for (const entry of entries) {
        if (
          x < entry.minX ||
          x > entry.maxX ||
          z < entry.minZ ||
          z > entry.maxZ
        ) {
          continue
        }
        if (pointInPolygon(x, z, entry.flat, 0)) return true
      }
      return false
    },
  }
}
