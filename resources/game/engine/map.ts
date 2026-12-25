import type { Point } from './geometry'
import type { RulesProfile } from './rules'
import type { MapState } from './state'
import { area, distance, inside, pointOf, TILE_WIDTH } from './geometry'
import { holdsResource, terrainIs } from './landscapes'
import { randomInt, seedRandom } from './random'

export const MAX_MAP_SIZE = 1024

export function emptyMap(width: number, height: number): MapState {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 8 || height < 8 || width > MAX_MAP_SIZE || height > MAX_MAP_SIZE) throw new RangeError(`Map size must be between 8 and ${MAX_MAP_SIZE} tiles`)
  const n = width * height
  return { width, height, terrain: new Uint8Array(n), elevation: new Uint8Array(n), resource: new Uint8Array(n), resourceAmount: new Uint16Array(n), object: new Uint8Array(n), objectAmount: new Uint16Array(n), objectSince: new Uint32Array(n), owner: new Uint8Array(n) }
}

export interface MapFeature { kind: 'terrain' | 'object' | 'resource' | 'elevation', id?: string, x: number, y: number, radius: number, amount?: number, density?: number }
export interface MapDescription { width: number, height: number, base: string, features: MapFeature[], seed?: number }

/** Builds a map from declarative features, used by tests, the editor and generated skirmish maps. */
export function describeMap(rules: RulesProfile, description: MapDescription): MapState {
  const map = emptyMap(description.width, description.height), random = seedRandom(description.seed ?? 1)
  const { width, height, terrain, elevation, object, objectAmount, resource, resourceAmount } = map
  const terrainMap = new Map<string, number>()
  for (let i = 0; i < rules.terrain.length; i++) terrainMap.set(rules.terrain[i]!.id, i)
  const objectMap = new Map<string, number>()
  for (let i = 0; i < rules.objects.length; i++) objectMap.set(rules.objects[i]!.id, i + 1)
  const goodMap = new Map<string, number>()
  for (let i = 0; i < rules.goods.length; i++) goodMap.set(rules.goods[i]!, i + 1)
  const terrainId = (id: string): number => {
    const found = terrainMap.get(id)
    if (found === undefined) throw new RangeError(`Unknown terrain ${id}`)
    return found
  }
  const objectId = (id: string): number => {
    const found = objectMap.get(id)
    if (found === undefined) throw new RangeError(`Unknown object ${id}`)
    return found
  }
  const goodId = (id: string): number => {
    const found = goodMap.get(id)
    if (found === undefined) throw new RangeError(`Unknown resource ${id}`)
    return found
  }
  terrain.fill(terrainId(description.base))
  for (let fi = 0; fi < description.features.length; fi++) {
    const f = description.features[fi]!
    const radius = f.radius, fx = f.x, fy = f.y
    const y0 = Math.max(0, fy - radius), y1 = Math.min(height - 1, fy + radius)
    const hasDensity = f.density !== undefined, densityCutoff = hasDensity ? f.density! * 1000 : 0
    if (f.kind === 'terrain') {
      let tid = -1
      for (let y = y0; y <= y1; y++) {
        const dy = y - fy, row = y * width
        const x0 = Math.max(0, fx + (dy >= 0 ? dy - radius : -radius))
        const x1 = Math.min(width - 1, fx + (dy >= 0 ? radius : radius + dy))
        for (let x = x0; x <= x1; x++) {
          if (hasDensity && randomInt(random, 1000) >= densityCutoff) continue
          if (tid < 0) tid = terrainId(f.id!)
          terrain[row + x] = tid
        }
      }
    }
    else if (f.kind === 'elevation') {
      const amount = f.amount ?? 0, denom = radius + 1
      for (let y = y0; y <= y1; y++) {
        const dy = y - fy, row = y * width
        const x0 = Math.max(0, fx + (dy >= 0 ? dy - radius : -radius))
        const x1 = Math.min(width - 1, fx + (dy >= 0 ? radius : radius + dy))
        for (let x = x0; x <= x1; x++) {
          if (hasDensity && randomInt(random, 1000) >= densityCutoff) continue
          const dx = x - fx
          const d = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
          const tile = row + x
          const next = Math.min(255, Math.round(amount * (1 - d / denom)))
          if (next > elevation[tile]!) elevation[tile] = next
        }
      }
    }
    else if (f.kind === 'object') {
      let oid = -1, amt = 0
      for (let y = y0; y <= y1; y++) {
        const dy = y - fy, row = y * width
        const x0 = Math.max(0, fx + (dy >= 0 ? dy - radius : -radius))
        const x1 = Math.min(width - 1, fx + (dy >= 0 ? radius : radius + dy))
        for (let x = x0; x <= x1; x++) {
          if (hasDensity && randomInt(random, 1000) >= densityCutoff) continue
          if (oid < 0) { oid = objectId(f.id!); amt = f.amount ?? rules.objects[oid - 1]!.amount }
          const tile = row + x
          object[tile] = oid; objectAmount[tile] = amt
        }
      }
    }
    else if (f.kind === 'resource') {
      let gid = -1
      const amt = Math.min(65535, f.amount ?? 1)
      for (let y = y0; y <= y1; y++) {
        const dy = y - fy, row = y * width
        const x0 = Math.max(0, fx + (dy >= 0 ? dy - radius : -radius))
        const x1 = Math.min(width - 1, fx + (dy >= 0 ? radius : radius + dy))
        for (let x = x0; x <= x1; x++) {
          if (hasDensity && randomInt(random, 1000) >= densityCutoff) continue
          if (gid < 0) gid = goodId(f.id!)
          const tile = row + x
          resource[tile] = gid; resourceAmount[tile] = amt
        }
      }
    }
  }
  return map
}

/** Deterministic generated landscape for skirmish and development play. Not an original map. */
export function generateMap(rules: RulesProfile, width: number, height: number, seed: number): MapState {
  const random = seedRandom(seed), features: MapFeature[] = []
  const at = (margin: number): Point => ({ x: margin + randomInt(random, width - margin * 2), y: margin + randomInt(random, height - margin * 2) })
  const river = rules.terrain.find(t => terrainIs(t, 'river'))
  for (let i = 0; i < Math.max(2, Math.floor(width * height / 2500)); i++) {
    const p = at(6), radius = 2 + randomInt(random, 4)
    features.push({ kind: 'terrain', id: 'water', ...p, radius }, { kind: 'resource', id: 'fish', ...p, radius: 3, amount: 20 })
    // Generated maps are engineering scenarios. Give river workers a real
    // freshwater branch; earlier profiles retain their original generation.
    if (river) for (let dy = 1; dy <= 4 && p.y + radius + dy < height; dy++) features.push({ kind: 'terrain', id: river.id, x: p.x, y: p.y + radius + dy, radius: 0 })
  }
  for (let i = 0; i < Math.max(2, Math.floor(width * height / 3000)); i++) {
    const p = at(8), ore = ['coal', 'ironore', 'goldore'][i % 3]!
    features.push({ kind: 'terrain', id: 'mountain', ...p, radius: 4 }, { kind: 'elevation', ...p, radius: 4, amount: 12 }, { kind: 'resource', id: ore, ...p, radius: 3, amount: 40 })
  }
  for (let i = 0; i < Math.max(3, Math.floor(width * height / 900)); i++) features.push({ kind: 'object', id: 'tree', ...at(3), radius: 3, density: 0.45 })
  for (let i = 0; i < Math.max(2, Math.floor(width * height / 2500)); i++) features.push({ kind: 'object', id: 'stone', ...at(4), radius: 1, density: 0.8 })
  const map = describeMap(rules, { width, height, base: 'grass', features, seed })
  const stone = rules.objects.findIndex(o => o.id === 'stone') + 1, tree = rules.objects.findIndex(o => o.id === 'tree') + 1
  for (let tile = 0; tile < map.terrain.length; tile++) {
    const kind = rules.terrain[map.terrain[tile]!]!
    if (kind.water || !kind.walkable || (terrainIs(kind, 'mountain') && map.object[tile] === tree)) { map.object[tile] = 0; map.objectAmount[tile] = 0 }
    if (map.resource[tile] && !holdsResource(kind, rules.goods[map.resource[tile]! - 1]!)) { map.resource[tile] = 0; map.resourceAmount[tile] = 0 }
    if (map.object[tile] === stone && kind.water) map.object[tile] = 0
  }
  return map
}

/** Add work sites only to free settlements. Duel, rival and shared seeded maps stay unchanged. */
export function prepareFreeSettlement(rules: RulesProfile, map: MapState, start: Point): void {
  // The castle pad reaches 12 tiles on some profiles. A six-tile clearing
  // leaves space for mine entrances, protected borders and vineyard slopes.
  const sites = area(map, start, 17).map(tile => pointOf(map, tile)).filter(p => distance(start, p) >= 14)
  const clearing = () => sites.find(p => inside(map, p.x - 6, p.y - 6) && inside(map, p.x + 6, p.y + 6)
    && area(map, p, 6).every(t => rules.terrain[map.terrain[t]!]!.buildable && !map.object[t] && !map.resource[t]))
  const mountain = rules.terrain.findIndex(kind => kind.id === 'mountain')
  for (const mineral of ['gems', 'sulfur']) {
    const id = rules.goods.indexOf(mineral)
    if (id < 0) continue
    const site = clearing()
    if (!site) continue
    for (const t of area(map, site, 2)) {
      map.terrain[t] = mountain
      map.resource[t] = id + 1
      map.resourceAmount[t] = 40
    }
  }
  const vines = rules.buildings.find(b => b.id === 'winery')?.workflow
  if (vines?.kind === 'cultivate' && vines.slope) {
    const hill = clearing()
    if (hill) for (const t of area(map, hill, 3)) map.elevation[t] = (4 - distance(hill, pointOf(map, t))) * vines.slope
  }
}

/** Picks the tile whose elevated projection is nearest to a view point. */
export function pick(map: MapState, viewX: number, viewY: number, height: (tile: number) => number = tile => map.elevation[tile]!): Point | null {
  const { width, height: mapHeight } = map
  let bestX = -1, bestY = -1, bestError = Infinity
  const row = Math.round(viewY / 9)
  const y0 = Math.max(0, row - 2), y1 = Math.min(mapHeight - 1, row + 59)
  for (let y = y0; y <= y1; y++) {
    const rowShift = y * 8, rowOffset = y * width, rowY = y * 9
    const x0 = Math.max(0, Math.floor((viewX + rowShift) / TILE_WIDTH) - 1)
    const x1 = Math.min(width - 1, Math.ceil((viewX + rowShift) / TILE_WIDTH) + 1)
    for (let x = x0; x <= x1; x++) {
      const vx = (x * TILE_WIDTH - rowShift - viewX) / TILE_WIDTH
      const vy = (rowY - height(rowOffset + x) * 2 - viewY) / 9
      const error = vx * vx + vy * vy
      if (error < bestError - 1e-9) { bestError = error; bestX = x; bestY = y }
    }
  }
  return bestError <= 1 && bestX >= 0 ? { x: bestX, y: bestY } : null
}

/**
 * Finds open, level land for a starting castle near a preferred point:
 * buildable terrain without water or objects in a radius, searched in rings.
 * An engineering choice for generated maps; original maps carry their own starts.
 */
export function findStart(rules: RulesProfile, map: MapState, near: Point, radius = 6): Point | null {
  const { width, height, terrain: mapTerrain, elevation: mapElevation, object: mapObject } = map
  const terrains = rules.terrain
  const castle = rules.buildings.find(b => b.id === 'castle')
  const outer = castle ? [...castle.footprint, ...castle.protected, castle.door].filter(([x, y]) => distance({ x, y }, { x: 0, y: 0 }) > radius) : []
  const open = (x: number, y: number): boolean => {
    let low = 255, high = 0
    for (let dy = -radius; dy <= radius; dy++) {
      const py = y + dy
      if (py < 0 || py >= height) return false
      const dx0 = dy >= 0 ? dy - radius : -radius
      const dx1 = dy >= 0 ? radius : radius + dy
      const row = py * width
      for (let dx = dx0; dx <= dx1; dx++) {
        const px = x + dx
        if (px < 0 || px >= width) return false
        const t = row + px
        if (!terrains[mapTerrain[t]!]!.buildable) return false
        const d = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
        if (d <= 3 && mapObject[t]) return false
        const elev = mapElevation[t]!
        if (elev < low) low = elev
        if (elev > high) high = elev
      }
    }
    if (high - low > 2) return false
    for (let i = 0; i < outer.length; i++) {
      const px = x + outer[i]![0], py = y + outer[i]![1]
      if (px < 0 || py < 0 || px >= width || py >= height || !terrains[mapTerrain[py * width + px]!]!.walkable) return false
    }
    return true
  }
  const limit = Math.max(width, height)
  for (let r = 0; r < limit; r++) {
    for (let dy = -r; dy <= r; dy++) {
      if (Math.abs(dy) === r) {
        for (let dx = -r; dx <= r; dx++) if (open(near.x + dx, near.y + dy)) return { x: near.x + dx, y: near.y + dy }
      }
      else {
        if (open(near.x - r, near.y + dy)) return { x: near.x - r, y: near.y + dy }
        if (open(near.x + r, near.y + dy)) return { x: near.x + r, y: near.y + dy }
      }
    }
  }
  return null
}
