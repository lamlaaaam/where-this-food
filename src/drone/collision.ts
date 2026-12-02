export interface BuildingCollider {
  /** Tallest building footprint containing the point, or 0 for open ground. */
  heightAt(x: number, z: number): number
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

  return {
    heightAt(x: number, z: number): number {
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
    },
  }
}

function pointInPolygon(x: number, z: number, flat: number[]): boolean {
  let inside = false
  const count = (flat.length - 1) / 2
  for (let i = 0, j = count - 1; i < count; j = i++) {
    const xi = flat[1 + i * 2]
    const zi = flat[2 + i * 2]
    const xj = flat[1 + j * 2]
    const zj = flat[2 + j * 2]
    if (
      (zi > z) !== (zj > z) &&
      x < ((xj - xi) * (z - zi)) / (zj - zi) + xi
    ) {
      inside = !inside
    }
  }
  return inside
}
