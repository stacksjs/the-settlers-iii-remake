import type { Point } from './geometry'
import type { PlayerView, Session } from './session'
import type { BuildingRule, RulesProfile } from './rules'
import type { Command, CommandResult, PlayerSettings } from './state'
import { suppliesWater, terrainIs } from './landscapes'
import { area, DIRECTIONS, distance, indexOf, inside, neighbours, pointOf } from './geometry'
import { footprint } from './context'
import { harvestableSite } from './production'
import { surveyedMineForecast } from './placement'
import { reachableTiles } from './routing'
import { observeClinic } from './healing'
import { structuralHealth } from './siege'
import { holds } from './territory'
import { carrierReserve } from './workforce'
import { perceivedHeight, perceivedObject, perceivedRouting, perceivedTerrain, wordsOf } from './perception'
import { shouldBuildCharcoalBackup } from './ai-traits'
import type { RoutingSurface } from './routing'
import { EMPTY_TILE_SET, TileBitSet } from './tile-set'

interface TerrainGroupCache {
  sea: Set<string>
  river: Set<string>
  mountain: Set<string>
  walkable: Set<string>
  seaMask: Uint8Array
  riverMask: Uint8Array
  mountainMask: Uint8Array
  walkableMask: Uint8Array
  groundMasks: Map<string, Uint8Array | null>
  buildingById: Map<string, BuildingRule>
}
const terrainGroupCache = new WeakMap<RulesProfile, TerrainGroupCache>()
function terrainGroupsOf(rules: RulesProfile): TerrainGroupCache {
  let cached = terrainGroupCache.get(rules)
  if (!cached) {
    const n = rules.terrain.length
    const sea = new Set<string>(), river = new Set<string>(), mountain = new Set<string>(), walkable = new Set<string>()
    const seaMask = new Uint8Array(n), riverMask = new Uint8Array(n), mountainMask = new Uint8Array(n), walkableMask = new Uint8Array(n)
    for (let i = 0; i < n; i++) {
      const t = rules.terrain[i]!
      if (t.water) { sea.add(t.id); seaMask[i] = 1 }
      if (suppliesWater(t)) { river.add(t.id); riverMask[i] = 1 }
      if (terrainIs(t, 'mountain')) { mountain.add(t.id); mountainMask[i] = 1 }
      if (t.walkable) { walkable.add(t.id); walkableMask[i] = 1 }
    }
    const groundMasks = new Map<string, Uint8Array | null>()
    const buildingById = new Map<string, BuildingRule>()
    for (let i = 0; i < rules.buildings.length; i++) {
      const b = rules.buildings[i]!
      buildingById.set(b.id, b)
      if (!b.ground) { groundMasks.set(b.id, null); continue }
      const m = new Uint8Array(n)
      for (let ti = 0; ti < n; ti++) if (b.ground.includes(rules.terrain[ti]!.id)) m[ti] = 1
      groundMasks.set(b.id, m)
    }
    cached = { sea, river, mountain, walkable, seaMask, riverMask, mountainMask, walkableMask, groundMasks, buildingById }
    terrainGroupCache.set(rules, cached)
  }
  return cached
}

let grainStampBuf = new Uint32Array(0)
let grainStampVal = 0
let grainSoilList = new Int32Array(0)

function terrainPredicate(o: Observation, group: 'sea' | 'river' | 'mountain'): (tile: number) => boolean {
  const groups = terrainGroupsOf(o.rules)
  const tc = o.terrainCode
  if (tc) {
    const mask = group === 'sea' ? groups.seaMask : group === 'river' ? groups.riverMask : groups.mountainMask
    return tile => { const code = tc(tile); return code >= 0 && mask[code] === 1 }
  }
  const ids = groups[group]
  return tile => ids.has(o.terrain(tile) ?? '')
}

// A computer player is a client like any other: it reads what its player may
// know and submits ordinary commands. It never touches simulation state, so it
// cannot conjure workers or goods, and its orders replay like a person's.

/** What a computer player may know: its view plus explored terrain and objects. Deposits come only from its own survey signs. */
export interface Observation {
  view: PlayerView, player: number, width: number, height: number
  civilization?: string
  /** The same wounded roster and hut reservations shown to the player. */
  clinic?: ReturnType<typeof observeClinic>
  /** Ticks between this player's decisions, when a computer player observes. */
  interval?: number
  /** The player's own settings, which any player can read in their menus. */
  settings: PlayerSettings
  /** Room above the reserve after this player's pending job changes. */
  spareCarriers?: number
  releaseRatio?: number | null
  /** The rules every player plays by. */
  rules: RulesProfile
  explored: (tile: number) => boolean
  terrain: (tile: number) => string | null
  /** Optional zero-allocation terrain index lookup (-1 when unexplored); matches terrain(tile). */
  terrainCode?: (tile: number) => number
  elevation: (tile: number) => number | null
  object: (tile: number) => string | null
  /** Optional zero-allocation object index lookup (0 when unexplored/empty); matches object(tile). */
  objectCode?: (tile: number) => number
  placement: (type: string, x: number, y: number) => string | null
  /** Whether a worker at a legal proposed site can reach a known own or neutral harvest target. */
  harvestable: (type: string, x: number, y: number) => boolean
  /** Known land a worker can reach from the door without crossing the border. */
  workingLand: (building: number) => ReadonlySet<number>
  /** Known tiles reachable by an own soldier through ordinary movement rules. */
  reachable: (soldier: number) => ReadonlySet<number>
  /** Optional derived topology cache bucket shared across ticks while navigation and explored tiles stay unchanged. */
  topoCache?: {
    nav: number
    expVer: number
    keepTile: number
    mainland?: ReadonlySet<number>
    sea?: ReadonlySet<number>
  }
}

const DIR_DX = [0, 1, 1, 0, -1, -1] as const
const DIR_DY = [-1, 0, 1, 1, 0, -1] as const

function hasMatchingNeighbour(width: number, height: number, tile: number, test: (n: number) => boolean): boolean {
  const x = tile % width, y = (tile - x) / width
  for (let d = 0; d < 6; d++) {
    const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
    if (nx >= 0 && ny >= 0 && nx < width && ny < height && test(ny * width + nx)) return true
  }
  return false
}

function cloneSettings(s: PlayerSettings): PlayerSettings {
  let distribution: PlayerSettings['distribution']
  if (s.distribution) {
    distribution = {}
    for (const good in s.distribution) distribution[good] = { ...s.distribution[good]! }
  }
  return {
    carrierRatio: s.carrierRatio,
    builderLimit: s.builderLimit,
    diggerLimit: s.diggerLimit,
    transportPriority: s.transportPriority.slice(),
    toolWeights: { ...s.toolWeights },
    urgentTools: s.urgentTools.slice(),
    stored: s.stored.slice(),
    ...(distribution ? { distribution } : {}),
    ...(s.recruit
      ? {
          recruit: {
            automatic: s.recruit.automatic,
            queue: { ...s.recruit.queue },
            ...(s.recruit.ratios ? { ratios: { ...s.recruit.ratios } } : {}),
            ...(s.recruit.waitForRank3 !== undefined ? { waitForRank3: s.recruit.waitForRank3 } : {}),
          },
        }
      : {}),
    ...(s.garrisonPolicy !== undefined ? { garrisonPolicy: s.garrisonPolicy } : {}),
    ...(s.autoRetreatPercent !== undefined ? { autoRetreatPercent: s.autoRetreatPercent } : {}),
    ...(s.rank !== undefined ? { rank: s.rank } : {}),
  }
}

const defaultExploredFns = new WeakSet<(tile: number) => boolean>()

export function observe(session: Session, player: number): Observation {
  const view = session.view(player), { map } = session.state, rules = session.rules
  const viewExplored = view.explored, terrains = rules.terrain, objects = rules.objects
  const explored = (t: number): boolean => viewExplored[t] === 1
  defaultExploredFns.add(explored)
  const viewer = session.state.players[player - 1]!
  const reserve = rules.carrierReserve && carrierReserve(session.context, player)
  let surface: RoutingSurface | null | undefined
  // Scouting and ferry planning can consult the same soldier in one decision.
  // Share that search only until the player observes the world again.
  const routes = new Map<number, ReadonlySet<number>>()
  const knownSurface = (): RoutingSurface | undefined => { if (surface === undefined) surface = perceivedRouting(session.context, viewer) ?? null; return surface ?? undefined }
  const ctx = session.context
  const nav = session.state.navigation
  const expVer = ctx.exploredVersion?.[player] ?? 0
  const topoMap = ctx.aiTopo ??= new Map()
  let topoCache = topoMap.get(player)
  if (!topoCache || topoCache.nav !== nav || topoCache.expVer !== expVer) {
    topoCache = { nav, expVer, keepTile: -1 }
    topoMap.set(player, topoCache)
  }
  return {
    ...(reserve ? { spareCarriers: reserve.remaining - reserve.minimum, releaseRatio: reserve.releaseRatio } : {}),
    clinic: observeClinic(session, player),
    view, player, civilization: viewer.civilization, width: map.width, height: map.height, explored, settings: cloneSettings(viewer.settings), rules,
    topoCache,
    terrain: t => (viewExplored[t] === 1 ? terrains[perceivedTerrain(map, viewer, t)]!.id : null),
    terrainCode: t => (viewExplored[t] === 1 ? perceivedTerrain(map, viewer, t) : -1),
    elevation: t => (viewExplored[t] === 1 ? perceivedHeight(map, viewer, t) : null),
    object: t => {
      if (viewExplored[t] !== 1) return null
      const obj = perceivedObject(map, viewer, t)
      return obj ? objects[obj - 1]!.id : null
    },
    objectCode: t => (viewExplored[t] === 1 ? perceivedObject(map, viewer, t) : 0),
    placement: (type, x, y) => session.placement(player, type, x, y),
    harvestable: (type, x, y) => harvestableSite(session.context, player, type, x, y, explored, knownSurface()),
    workingLand: id => {
      const b = view.buildings.find(b => b.id === id && b.owner === player)
      return b && view.owner[b.door] === player ? reachableTiles(session.context, b.door, {
        territory: player, allowedMask: viewExplored, surface: knownSurface(),
      }) : new Set<number>()
    },
    reachable: id => {
      const soldier = view.settlers.find(s => s.id === id && s.owner === player && s.rank !== undefined)
      if (!soldier) return new Set<number>()
      const origin = indexOf(map, soldier.x, soldier.y)
      const known = routes.get(origin)
      if (known) return known
      const surf = knownSurface()
      // Reuse any previously computed component containing this enterable soldier origin.
      const originTraversable = surf
        ? (surf.terrain(origin).walkable && !surf.object(origin)?.blocks && !surf.building(origin))
        : (ctx.index.buildingAt[origin] === 0 && ctx.terrainStepCost[map.terrain[origin]!]! > 0 && ctx.objectBlocks[map.object[origin]!] === 0)
      if (originTraversable && viewExplored[origin] === 1) {
        for (const existing of routes.values()) {
          if (existing.has(origin)) { routes.set(origin, existing); return existing }
        }
      }
      const tiles = reachableTiles(session.context, origin, { allowedMask: viewExplored, surface: surf })
      routes.set(origin, tiles)
      return tiles
    },
  }
}

type Order = Pick<Command, 'type'> & Record<string, unknown>
interface Want { building: string, count: number, near: (o: Observation) => Point[], when?: (o: Observation, have: (type: string) => number) => boolean }

const buildingRuleMaps = new WeakMap<RulesProfile, Map<string, BuildingRule>>()
function ruleById(rules: RulesProfile, id: string): BuildingRule | undefined {
  let map = buildingRuleMaps.get(rules)
  if (!map) {
    map = new Map()
    for (let i = 0; i < rules.buildings.length; i++) {
      const b = rules.buildings[i]!
      map.set(b.id, b)
    }
    buildingRuleMaps.set(rules, map)
  }
  return map.get(id)
}

function own(o: Observation, type: string): number {
  let count = 0
  const buildings = o.view.buildings, player = o.player
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner === player && b.type === type) count++
  }
  return count
}
function home(o: Observation): Point[] {
  const buildings = o.view.buildings, player = o.player
  let castles = 0, firstCastle: Observation['view']['buildings'][number] | undefined
  let firstFort: Observation['view']['buildings'][number] | undefined
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner !== player) continue
    if (b.type === 'castle') {
      castles++
      if (!firstCastle) firstCastle = b
      if (!firstFort) firstFort = b
    }
    else if (b.type === 'small-tower' && !firstFort) {
      firstFort = b
    }
  }
  const b = castles > 1 ? homeKeep(o) : firstFort
  return b ? [{ x: b.x, y: b.y }] : []
}
/**
 * The castle the player lives around. A castle taken from an enemy across the water has a lower number than the
 * player's own may have, and no settlers: home is the castle with the most of the player's working people near it.
 */
export function homeKeep(o: Observation): Observation['view']['buildings'][number] | undefined {
  const buildings = o.view.buildings, player = o.player
  const castles: Observation['view']['buildings'][number][] = []
  let firstOwn: Observation['view']['buildings'][number] | undefined
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner !== player) continue
    if (!firstOwn) firstOwn = b
    if (b.type === 'castle') castles.push(b)
  }
  if (castles.length < 2) return castles[0] ?? firstOwn
  const settlers = o.view.settlers
  const workers: Observation['view']['settlers'][number][] = []
  for (let i = 0; i < settlers.length; i++) {
    const s = settlers[i]!
    if (s.owner === player && s.rank === undefined && !s.inside) workers.push(s)
  }
  let best = castles[0]!, bestN = -1
  for (let ci = 0; ci < castles.length; ci++) {
    const c = castles[ci]!
    let n = 0
    for (let wi = 0; wi < workers.length; wi++) {
      if (distance(workers[wi]!, c) <= 30) n++
    }
    if (n > bestN || (n === bestN && c.id < best.id)) { best = c; bestN = n }
  }
  return best
}
/** Every owned military building, castle first: large buildings search for room around each. */
function holdings(o: Observation): Point[] {
  const out: Point[] = [], buildings = o.view.buildings, player = o.player
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner === player && (b.type === 'castle' || b.type === 'small-tower')) out.push({ x: b.x, y: b.y })
  }
  return out
}
/** Known matching tiles, nearest the worker or settlement first. Neutral land is opt-in. */
function find(o: Observation, test: (t: number) => boolean, limit = 6, options: { near?: Point, neutral?: boolean, preferOwned?: boolean, maxDist?: number } = {}): Point[] {
  const center = options.near ?? home(o)[0]
  if (!center || limit <= 0) return []
  const { width, height, explored } = o, size = width * height, ownerLayer = o.view.owner, expLayer = o.view.explored
  const customExplored = !defaultExploredFns.has(explored)
  const expWords = customExplored ? null : wordsOf(expLayer)
  const player = o.player, neutral = !!options.neutral, preferOwned = !!options.preferOwned
  const ownWords = !neutral ? wordsOf(ownerLayer) : null
  const pow2 = (width & (width - 1)) === 0
  const wMask = width - 1
  const wShift = pow2 ? 31 - Math.clz32(width) : 0
  const cx = center.x, cy = center.y
  const maxDist = options.maxDist
  if (limit === 1 && maxDist !== undefined) {
    let bestTile = -1, bestOwned = 2, bestDist = maxDist + 1
    const y0 = Math.max(0, cy - maxDist), y1 = Math.min(height - 1, cy + maxDist)
    const x0 = Math.max(0, cx - maxDist), x1 = Math.min(width - 1, cx + maxDist)
    for (let y = y0; y <= y1; y++) {
      const row = y * width, dy = cy - y, ady = dy < 0 ? -dy : dy
      for (let x = x0; x <= x1; x++) {
        const dx = cx - x, adx = dx < 0 ? -dx : dx
        const d = (dx >= 0) === (dy >= 0) ? (adx > ady ? adx : ady) : adx + ady
        if (d > maxDist || d > bestDist) continue
        const t = row + x
        if (customExplored ? !explored(t) : expLayer[t] !== 1) continue
        const ownVal = ownerLayer[t]!
        if (ownVal !== player && (!neutral || ownVal !== 0)) continue
        const ownedRank = preferOwned ? (ownVal !== player ? 1 : 0) : 0
        if (ownedRank > bestOwned || (ownedRank === bestOwned && d >= bestDist)) continue
        if (!test(t)) continue
        bestOwned = ownedRank; bestDist = d; bestTile = t
      }
    }
    if (bestTile < 0) return []
    const bx = pow2 ? (bestTile & wMask) : (bestTile % width)
    return [{ x: bx, y: pow2 ? (bestTile >> wShift) : ((bestTile - bx) / width) }]
  }
  if (limit === 1) {
    let bestTile = -1, bestOwned = 2, bestDist = 0x7FFFFFFF
    for (let t = 0; t < size; t++) {
      if ((t & 3) === 0) {
        if (expWords && ownWords) {
          while (t + 4 <= size && (expWords[t >> 2] === 0 || ownWords[t >> 2] === 0)) {
            if (t + 16 <= size && (expWords[(t >> 2) + 1] === 0 || ownWords[(t >> 2) + 1] === 0)
              && (expWords[(t >> 2) + 2] === 0 || ownWords[(t >> 2) + 2] === 0)
              && (expWords[(t >> 2) + 3] === 0 || ownWords[(t >> 2) + 3] === 0)) t += 16
            else t += 4
          }
          if (t >= size) break
        }
        else if (expWords) {
          while (t + 4 <= size && expWords[t >> 2] === 0) {
            if (t + 16 <= size && expWords[(t >> 2) + 1] === 0 && expWords[(t >> 2) + 2] === 0 && expWords[(t >> 2) + 3] === 0) t += 16
            else t += 4
          }
          if (t >= size) break
        }
        else if (ownWords) {
          while (t + 4 <= size && ownWords[t >> 2] === 0) t += 4
          if (t >= size) break
        }
      }
      if (customExplored ? !explored(t) : expLayer[t] !== 1) continue
      const ownVal = ownerLayer[t]!
      if (ownVal !== player && (!neutral || ownVal !== 0)) continue
      if (!test(t)) continue
      const ownedRank = preferOwned ? (ownVal !== player ? 1 : 0) : 0
      if (ownedRank > bestOwned) continue
      const x = pow2 ? (t & wMask) : (t % width)
      const y = pow2 ? (t >> wShift) : ((t - x) / width)
      const dx = cx - x, dy = cy - y
      const d = (dx >= 0) === (dy >= 0)
        ? ((dx < 0 ? -dx : dx) > (dy < 0 ? -dy : dy) ? (dx < 0 ? -dx : dx) : (dy < 0 ? -dy : dy))
        : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
      if (ownedRank < bestOwned || d < bestDist) {
        bestOwned = ownedRank; bestDist = d; bestTile = t
      }
    }
    if (bestTile < 0) return []
    const bx = pow2 ? (bestTile & wMask) : (bestTile % width)
    return [{ x: bx, y: pow2 ? (bestTile >> wShift) : ((bestTile - bx) / width) }]
  }
  if (limit <= 16) {
    const topTiles: number[] = []
    const topKeys: number[] = []
    for (let t = 0; t < size; t++) {
      if ((t & 3) === 0) {
        if (expWords && ownWords) {
          while (t + 4 <= size && (expWords[t >> 2] === 0 || ownWords[t >> 2] === 0)) {
            if (t + 16 <= size && (expWords[(t >> 2) + 1] === 0 || ownWords[(t >> 2) + 1] === 0)
              && (expWords[(t >> 2) + 2] === 0 || ownWords[(t >> 2) + 2] === 0)
              && (expWords[(t >> 2) + 3] === 0 || ownWords[(t >> 2) + 3] === 0)) t += 16
            else t += 4
          }
          if (t >= size) break
        }
        else if (expWords) {
          while (t + 4 <= size && expWords[t >> 2] === 0) {
            if (t + 16 <= size && expWords[(t >> 2) + 1] === 0 && expWords[(t >> 2) + 2] === 0 && expWords[(t >> 2) + 3] === 0) t += 16
            else t += 4
          }
          if (t >= size) break
        }
        else if (ownWords) {
          while (t + 4 <= size && ownWords[t >> 2] === 0) t += 4
          if (t >= size) break
        }
      }
      if (customExplored ? !explored(t) : expLayer[t] !== 1) continue
      const ownVal = ownerLayer[t]!
      if (ownVal !== player && (!neutral || ownVal !== 0)) continue
      if (!test(t)) continue
      const ownedRank = preferOwned && ownVal !== player ? 1 : 0
      const x = pow2 ? (t & wMask) : (t % width)
      const y = pow2 ? (t >> wShift) : ((t - x) / width)
      const dx = cx - x, dy = cy - y
      const d = (dx >= 0) === (dy >= 0)
        ? ((dx < 0 ? -dx : dx) > (dy < 0 ? -dy : dy) ? (dx < 0 ? -dx : dx) : (dy < 0 ? -dy : dy))
        : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
      const key = (ownedRank << 20) | d
      const len = topKeys.length
      if (len === limit && key >= topKeys[len - 1]!) continue
      let pos = len < limit ? len : len - 1
      while (pos > 0 && key < topKeys[pos - 1]!) {
        topKeys[pos] = topKeys[pos - 1]!
        topTiles[pos] = topTiles[pos - 1]!
        pos--
      }
      topKeys[pos] = key
      topTiles[pos] = t
    }
    const out: Point[] = []
    for (let i = 0; i < topTiles.length; i++) {
      const t = topTiles[i]!, x = pow2 ? (t & wMask) : (t % width)
      out.push({ x, y: pow2 ? (t >> wShift) : ((t - x) / width) })
    }
    return out
  }
  const tiles: number[] = []
  const keys: number[] = []
  for (let t = 0; t < size; t++) {
    if ((t & 3) === 0) {
      if (expWords && ownWords) {
        while (t + 4 <= size && (expWords[t >> 2] === 0 || ownWords[t >> 2] === 0)) {
          if (t + 16 <= size && (expWords[(t >> 2) + 1] === 0 || ownWords[(t >> 2) + 1] === 0)
            && (expWords[(t >> 2) + 2] === 0 || ownWords[(t >> 2) + 2] === 0)
            && (expWords[(t >> 2) + 3] === 0 || ownWords[(t >> 2) + 3] === 0)) t += 16
          else t += 4
        }
        if (t >= size) break
      }
      else if (expWords) {
        while (t + 4 <= size && expWords[t >> 2] === 0) {
          if (t + 16 <= size && expWords[(t >> 2) + 1] === 0 && expWords[(t >> 2) + 2] === 0 && expWords[(t >> 2) + 3] === 0) t += 16
          else t += 4
        }
        if (t >= size) break
      }
      else if (ownWords) {
        while (t + 4 <= size && ownWords[t >> 2] === 0) t += 4
        if (t >= size) break
      }
    }
    if (customExplored ? !explored(t) : expLayer[t] !== 1) continue
    const ownVal = ownerLayer[t]!
    if (ownVal !== player && (!neutral || ownVal !== 0)) continue
    if (!test(t)) continue
    const ownedRank = preferOwned && ownVal !== player ? 1 : 0
    const x = pow2 ? (t & wMask) : (t % width)
    const y = pow2 ? (t >> wShift) : ((t - x) / width)
    const dx = cx - x, dy = cy - y
    const d = (dx >= 0) === (dy >= 0)
      ? ((dx < 0 ? -dx : dx) > (dy < 0 ? -dy : dy) ? (dx < 0 ? -dx : dx) : (dy < 0 ? -dy : dy))
      : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
    tiles.push(t)
    keys.push((ownedRank << 20) | d)
  }
  const count = tiles.length
  if (count === 0) return []
  if (count === 1) {
    const t = tiles[0]!, x = pow2 ? (t & wMask) : (t % width)
    return [{ x, y: pow2 ? (t >> wShift) : ((t - x) / width) }]
  }
  const order = new Array<number>(count)
  for (let i = 0; i < count; i++) order[i] = i
  order.sort((a, b) => keys[a]! - keys[b]! || tiles[a]! - tiles[b]!)
  const take = Math.min(limit, count)
  const out = new Array<Point>(take)
  for (let i = 0; i < take; i++) {
    const t = tiles[order[i]!]!, x = pow2 ? (t & wMask) : (t % width)
    out[i] = { x, y: pow2 ? (t >> wShift) : ((t - x) / width) }
  }
  return out
}
function signs(o: Observation, good: string): Point[] {
  const out: Point[] = [], list = o.view.signs, ownerLayer = o.view.owner, player = o.player, width = o.width
  for (let i = 0; i < list.length; i++) {
    const s = list[i]!
    if (s.good === good && s.amount > 0 && ownerLayer[s.tile] === player) {
      const x = s.tile % width
      out.push({ x, y: (s.tile - x) / width })
    }
  }
  return out
}

/** Existing and planned producers can supply a chain without naming one building type. */
function hasProducer(o: Observation, good: string, phase?: 'active'): boolean {
  const buildings = o.view.buildings, player = o.player, rules = o.rules
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner !== player || b.suspended || (phase && b.phase !== phase)) continue
    if (b.shortage === 'no-resources' || b.shortage === 'exhausted') continue
    if ((ruleById(rules, b.type)?.outputs[good] ?? 0) > 0) return true
  }
  return false
}

const BAKING: Want[] = [
  { building: 'grain-farm', count: 1, near: holdings, when: (_o, have) => have('waterworks') > 0 },
  { building: 'mill', count: 1, near: holdings, when: (_o, have) => have('grain-farm') > 0 },
  { building: 'bakery', count: 1, near: holdings, when: (_o, have) => have('mill') > 0 },
]

// A scout or ally can reveal a distant lake across an unexplored gap.
// Expand only toward a known bank connected to this settlement. Gathering
// itself requires an owned tile to stand on, even for a neutral source.
function waterSource(o: Observation, group: 'sea' | 'river', gathering = false): (tile: number) => boolean {
  const matches = terrainPredicate(o, group), joined = mainland(o)
  const { width, height } = o, ownerLayer = o.view.owner, player = o.player
  return tile => {
    const ownVal = ownerLayer[tile]!
    if ((ownVal !== 0 && ownVal !== player) || !matches(tile)) return false
    return hasMatchingNeighbour(width, height, tile, next => joined.has(next) && (ownerLayer[next] === player || (!gathering && ownerLayer[next] === 0)))
  }
}

/** A fishing hut is the shortest route to a meal. Inland miners can eat bread
 * without ever reaching the coast. Use only water the settlement has seen. */
function mineFoodPlan(o: Observation): Want[] {
  const shore = find(o, waterSource(o, 'sea'), 6, { neutral: true, preferOwned: true })
  if (!own(o, 'fisher') && shore.length && placeNear(o, 'fisher', shore))
    return [{ building: 'fisher', count: 1, near: () => shore }]
  if (own(o, 'waterworks')) return BAKING
  const river = find(o, waterSource(o, 'river'), 6, { neutral: true, preferOwned: true })
  if (river.length) return [{ building: 'waterworks', count: 1, near: () => river }]
  return shore.length ? [{ building: 'fisher', count: 1, near: () => shore }] : []
}

/** A full field can be waiting for its first harvest. Move only when no
 * crops remain, and prefer a patch with room for several planting trips. */
function grainField(o: Observation, farm: PlayerView['buildings'][number]): Point | null {
  const bMap = terrainGroupsOf(o.rules).buildingById
  const work = bMap.get(farm.type)?.workflow
  if (work?.kind !== 'cultivate' || work.output !== 'grain') return null
  const w = o.width, h = o.height, size = w * h
  if (grainStampBuf.length < size) { grainStampBuf = new Uint32Array(size); grainStampVal = 0 }
  if (grainStampVal >= 0xFFFF_FFF0) { grainStampBuf.fill(0); grainStampVal = 0 }
  const curStamp = ++grainStampVal
  const resStamp = ++grainStampVal
  const soilStamp = ++grainStampVal
  const wr = work.radius
  const cx0 = farm.workArea.x, cy0 = farm.workArea.y
  for (let dy = -wr; dy <= wr; dy++) {
    const ny = cy0 + dy
    if (ny < 0 || ny >= h) continue
    const dxMin = Math.max(-wr, dy - wr), dxMax = Math.min(wr, dy + wr)
    for (let dx = dxMin; dx <= dxMax; dx++) {
      const nx = cx0 + dx
      if (nx < 0 || nx >= w) continue
      const tile = ny * w + nx
      const crop = o.object(tile)
      if (crop === work.plant || crop === work.ripe) return null
      grainStampBuf[tile] = curStamp
    }
  }
  const reachable = o.workingLand(farm.id)
  const stacks = o.view.stacks
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i]!
    if (st.role === 'ground') grainStampBuf[st.tile] = resStamp
  }
  const bldgs = o.view.buildings
  for (let i = 0; i < bldgs.length; i++) {
    const b = bldgs[i]!
    const rule = bMap.get(b.type)!
    const prot = rule.protected
    for (let pi = 0; pi < prot.length; pi++) {
      const px = b.x + prot[pi]![0], py = b.y + prot[pi]![1]
      if (px >= 0 && py >= 0 && px < w && py < h) grainStampBuf[py * w + px] = resStamp
    }
    const dx = b.x + rule.door[0], dy = b.y + rule.door[1]
    if (dx >= 0 && dy >= 0 && dx < w && dy < h) grainStampBuf[dy * w + dx] = resStamp
  }
  const sr = wr * 3
  const maxSoil = (2 * sr + 1) * (2 * sr + 1)
  if (grainSoilList.length < maxSoil) grainSoilList = new Int32Array(maxSoil)
  let soilCount = 0
  const gr = work.groundRadius ?? 1
  const workGround = work.ground
  const fx = farm.x, fy = farm.y
  for (let dy = -sr; dy <= sr; dy++) {
    const ny = fy + dy
    if (ny < 0 || ny >= h) continue
    const dxMin = Math.max(-sr, dy - sr), dxMax = Math.min(sr, dy + sr)
    for (let dx = dxMin; dx <= dxMax; dx++) {
      const nx = fx + dx
      if (nx < 0 || nx >= w) continue
      const tile = ny * w + nx
      if (!reachable.has(tile) || grainStampBuf[tile] === resStamp || o.object(tile)) continue
      if (workGround) {
        let ok = true
        for (let gdy = -gr; gdy <= gr && ok; gdy++) {
          const gy = ny + gdy
          if (gy < 0 || gy >= h) continue
          const gdxMin = Math.max(-gr, gdy - gr), gdxMax = Math.min(gr, gdy + gr)
          for (let gdx = gdxMin; gdx <= gdxMax; gdx++) {
            const gx = nx + gdx
            if (gx < 0 || gx >= w) continue
            if (!workGround.includes(o.terrain(gy * w + gx) ?? '')) { ok = false; break }
          }
        }
        if (!ok) continue
      }
      const inCurrent = grainStampBuf[tile] === curStamp
      grainStampBuf[tile] = inCurrent ? (soilStamp | 0x80000000) >>> 0 : soilStamp
      grainSoilList[soilCount++] = tile
    }
  }
  let field: Point | null = null, best = 0, bestDist = Infinity
  for (let si = 0; si < soilCount; si++) {
    const tile = grainSoilList[si]!
    // Skip tiles inside current workArea (marked with high bit)
    if (grainStampBuf[tile] !== soilStamp) continue
    const px = tile % w, py = (tile - px) / w
    let count = 0
    for (let dy = -wr; dy <= wr; dy++) {
      const ny = py + dy
      if (ny < 0 || ny >= h) continue
      const dxMin = Math.max(-wr, dy - wr), dxMax = Math.min(wr, dy + wr)
      for (let dx = dxMin; dx <= dxMax; dx++) {
        const nx = px + dx
        if (nx < 0 || nx >= w) continue
        const sv = grainStampBuf[ny * w + nx]!
        if ((sv & 0x7FFFFFFF) === soilStamp) count++
      }
    }
    if (count > best) {
      field = { x: px, y: py }
      best = count
      bestDist = distance(field, farm)
    }
    else if (count === best && field) {
      const d = distance({ x: px, y: py }, farm)
      if (d < bestDist) {
        field = { x: px, y: py }
        bestDist = d
      }
    }
  }
  return field
}

const allResourceAnchors = new WeakSet<Point[]>()
const objectIdCache = new WeakMap<RulesProfile, Map<string, number>>()
function objectIdOf(rules: RulesProfile, id: string): number {
  let map = objectIdCache.get(rules)
  if (!map) {
    map = new Map()
    for (let i = 0; i < rules.objects.length; i++) map.set(rules.objects[i]!.id, i + 1)
    objectIdCache.set(rules, map)
  }
  return map.get(id) ?? 0
}
function objectPredicate(o: Observation, id: string): (t: number) => boolean {
  const oc = o.objectCode
  if (oc) {
    const code = objectIdOf(o.rules, id)
    return t => oc(t) === code
  }
  return t => o.object(t) === id
}
function findAllHarvestAnchors(o: Observation, id: string): Point[] {
  const pts = find(o, objectPredicate(o, id), o.width * o.height, { neutral: true, preferOwned: true })
  allResourceAnchors.add(pts)
  return pts
}

/** The declared build policy, in priority order. Engineering choice, not the original AI. */
const POLICY: Want[] = [
  { building: 'woodcutter', count: 2, near: o => findAllHarvestAnchors(o, 'tree') },
  { building: 'stonecutter', count: 1, near: o => findAllHarvestAnchors(o, 'stone') },
  { building: 'sawmill', count: 1, near: home },
  { building: 'forester', count: 1, near: o => find(o, objectPredicate(o, 'tree')), when: (_o, have) => have('woodcutter') > 0 },
  { building: 'small-residence', count: 1, near: home, when: (o, have) => have('sawmill') > 0 && (o.view.professions.carrier ?? 0) < 20 },
  { building: 'fisher', count: 1, near: o => find(o, terrainPredicate(o, 'sea')), when: (_o, have) => have('sawmill') > 0 },
  { building: 'waterworks', count: 1, near: o => find(o, terrainPredicate(o, 'river')), when: (_o, have) => have('fisher') > 0 },
  ...BAKING,
  { building: 'coal-mine', count: 1, near: o => signs(o, 'coal'), when: o => !hasProducer(o, 'coal') },
  { building: 'charcoal-maker', count: 1, near: holdings, when: o => !hasProducer(o, 'coal')
    && !!ruleById(o.rules, 'charcoal-maker')
    && (shouldBuildCharcoalBackup(o)
      // Burning the bootstrap planks before ore or a coal consumer exists can
      // prevent that mine from ever finishing. Build this route on actual demand.
      || ((hasProducer(o, 'ironore', 'active') || o.view.buildings.some(b => b.owner === o.player && !b.suspended && (ruleById(o.rules, b.type)?.inputs.coal ?? 0) > 0))
        && ['sawmill', 'forester'].every(type => o.view.buildings.some(b => b.owner === o.player && b.type === type && b.phase === 'active' && !b.suspended)))) },
  { building: 'iron-mine', count: 1, near: o => signs(o, 'ironore') },
  { building: 'iron-smelter', count: 1, near: holdings, when: (o, have) => hasProducer(o, 'coal') && have('iron-mine') > 0 },
  { building: 'toolsmith', count: 1, near: holdings, when: (_o, have) => have('iron-smelter') > 0 },
  { building: 'storage', count: 1, near: holdings, when: o => o.view.buildings.some(b => b.owner === o.player && b.shortage === 'output-full') },
  { building: 'small-residence', count: 3, near: holdings, when: (o, have) => have('bakery') > 0 && (o.view.professions.carrier ?? 0) < 25 },
]

export interface EconomicAI {
  player: number, interval: number, decide: (o: Observation) => Order[], results: CommandResult[]
  /** What held the economy back at the last decision, and whether a legal action can still free it. For display and tests only. */
  diagnosis: Diagnosis[]
}

/**
 * One reason the computer's economy is held back, read from its own view. Kinds
 * follow the issue's shortages: tools, food, population, delivery, exhausted
 * working areas, and building materials. A recovery is the ordinary command the
 * computer gives for it; an unrecoverable state is one no legal action can free.
 */
export interface Diagnosis {
  kind: 'tool' | 'food' | 'population' | 'delivery' | 'exhausted' | 'materials'
  material?: 'plank' | 'stone'
  building: number, detail: string
  recovery: { type: 'demolish', building: number } | { type: 'urgent-tool', tool: string } | { type: 'dismiss', profession: string, count: number } | { type: 'geologist', settler: number, action: 'recall' } | null
  recoverable: boolean
}

/** Free planks below which plank-burning charcoal makers are stood down; they work again at twice this. An engineering choice. */
export const PLANK_RESERVE = 10
const HARVESTERS = new Set(['woodcutter', 'stonecutter', 'fisher', 'coal-mine', 'iron-mine', 'gold-mine'])
/** Goods any player can hand out: loose piles, doorsteps and storage, not what sites and inputs already hold. */
function free(o: Observation, good: string): number {
  let total = 0
  const stacks = o.view.stacks, player = o.player
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i]!
    if (st.owner === player && st.good === good && (st.role === 'ground' || st.role === 'output' || st.role === 'storage')) total += st.amount
  }
  return total
}

/** Own unreserved tools can be offered to a new job; committed tools cannot be taken by a survey. */
function offered(o: Observation, good: string): number {
  let total = 0
  const stacks = o.view.stacks, player = o.player
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i]!
    if (st.owner === player && st.good === good && (st.role === 'ground' || st.role === 'output' || st.role === 'storage')) total += st.available ?? st.amount
  }
  return total
}

/** Bootstrap checks use only owned people, available goods and known residence capacity. */
function recoveryCapacity(o: Observation, prefilteredMine?: Observation['view']['buildings']) {
  const mine = prefilteredMine ?? o.view.buildings.filter(b => b.owner === o.player)
  const people: Observation['view']['settlers'] = []
  const specialists: Observation['view']['settlers'] = []
  let carriers = 0, builder = false, geologistHammer = false
  for (let i = 0; i < o.view.settlers.length; i++) {
    const s = o.view.settlers[i]!
    if (s.owner !== o.player) continue
    people.push(s)
    if (s.profession === 'carrier') carriers++
    else if (s.profession === 'builder') builder = true
    else if (s.profession === 'geologist' || s.profession === 'pioneer') {
      specialists.push(s)
      if (s.profession === 'geologist' && s.tool === 'hammer') geologistHammer = true
    }
  }
  const births = mine.some(b => b.phase === 'active' && (b.residentsRemaining ?? 0) > 0)
  const staffedSmith = mine.some(b => {
    if (b.phase !== 'active' || !b.worker) return false
    const work = ruleById(o.rules, b.type)?.workflow
    return work?.kind === 'craft' && work.choices.includes('hammer')
  })
  const smithProfessions = o.rules.buildings.filter(b => b.workflow.kind === 'craft' && b.workflow.choices.includes('hammer') && mine.some(m => m.type === b.id && m.phase === 'active')).map(b => b.worker)
  const equippedSmith = smithProfessions.length > 0 && people.some(s => smithProfessions.includes(s.profession) && s.tool === 'hammer')
  const idle = specialists.filter(s => !s.inside && !s.cargo && s.action !== 'walking' && (!s.busy || s.diagnostic === 'duty complete'))
  const reclaim = idle.find(s => s.tool === 'hammer')
  const carry = carriers > 0 || births || specialists.length > 0
  const hammer = free(o, 'hammer') > 0 || geologistHammer
  const forge = staffedSmith || equippedSmith || hammer
  const workforce = people.length > 0 || births
  const build = workforce && carry && (builder || forge)
  const food = o.rules.foods.some(g => free(o, g) > 0) || o.rules.buildings.some(rule => Object.keys(rule.outputs).some(g => o.rules.foods.includes(g))
    && (mine.some(b => b.type === rule.id && b.phase === 'active' && b.worker && !b.suspended && !['exhausted', 'no-resources'].includes(b.shortage ?? ''))
      || (build && (rule.worker === null || people.some(s => s.profession === rule.worker) || forge || free(o, o.rules.professions.find(p => p.id === rule.worker)?.tool ?? '') > 0))))
  // Preserve the surveyor while the metal chain still needs deposits. Once a
  // smith has its inputs, its hammer can create replacements for the surveyor.
  const smithReady = mine.some(b => {
    const work = ruleById(o.rules, b.type)?.workflow
    return b.phase === 'active' && work?.kind === 'craft' && work.choices.includes('hammer')
      && Object.entries(work.inputs).every(([good, amount]) => o.view.stacks.some(st => st.building === b.id && st.role === 'input' && st.good === good && st.amount >= amount))
  })
  const releaseHammer = !free(o, 'hammer') && !staffedSmith && !equippedSmith && (!builder || smithReady)
  // Do not recruit another construction crew with the smith's only bootstrap
  // hammer while it is being returned and carried to the existing workshop.
  const awaitingSmith = builder && !staffedSmith && !equippedSmith && smithProfessions.length > 0 && hammer
  return { people, workforce, carry, build, forge, food, awaitingSmith, reclaim: !carriers ? idle[0] : releaseHammer ? reclaim : undefined }
}

/**
 * Reads the computer's view for deadlocks and chooses one legal recovery for each:
 * an urgent order for a missing tool, food for hungry mines, residences for
 * missing workers, storage for full doorsteps, demolition of a building whose
 * working area is used up, and demolition of idle buildings when their refund is
 * the only way left to pay for a sawmill or woodcutter. With no planks, logs or
 * refunds left to build those, the economy is recognised as unrecoverable.
 */
const aiStaticRulesCache = new WeakMap<RulesProfile, {
  tools: Map<string, string | null>
  workers: Map<string, string | null>
  blockedIds: Set<string>
  walkableIds: Set<string>
}>()

function aiStaticRules(rules: RulesProfile) {
  let c = aiStaticRulesCache.get(rules)
  if (!c) {
    c = {
      tools: new Map(rules.professions.map(p => [p.id, p.tool])),
      workers: new Map(rules.buildings.map(b => [b.id, b.worker])),
      blockedIds: new Set(rules.objects.filter(object => object.blocks).map(object => object.id)),
      walkableIds: new Set(rules.terrain.filter(t => t.walkable).map(t => t.id)),
    }
    aiStaticRulesCache.set(rules, c)
  }
  return c
}

let frontierTileScratch = new Int32Array(0)

export function diagnose(o: Observation): Diagnosis[] {
  const found: Diagnosis[] = [], mine = o.view.buildings.filter(b => b.owner === o.player)
  const active = (type: string): boolean => mine.some(b => b.type === type && b.phase === 'active')
  const capacity = recoveryCapacity(o, mine), hasPeople = capacity.workforce && capacity.carry
  if (!hasPeople) found.push({ kind: 'population', building: 0, detail: 'no carriers, returning specialists or future residents can deliver construction materials', recovery: null, recoverable: false })
  if (hasPeople && !capacity.build) found.push({ kind: 'tool', building: 0, detail: 'no builder, available hammer or equipped tool smith can bootstrap construction', recovery: null, recoverable: false })
  const person = capacity.reclaim
  if (person) {
    const recall = o.rules.geologistOrders && person.profession === 'geologist' && o.view.owner[person.y * o.width + person.x] !== o.player
    found.push({ kind: 'tool', building: 0, detail: 'return an idle specialist and its equipment to bootstrap construction',
      recovery: recall ? { type: 'geologist', settler: person.id, action: 'recall' } : { type: 'dismiss', profession: person.profession, count: 1 },
      recoverable: true })
  }
  const urgent = new Set(o.settings.urgentTools)
  for (const b of mine) {
    const shortage = b.shortage
    if (!shortage) continue
    if (shortage.startsWith('tool:')) {
      // A tool lying free will be fetched; otherwise only a working smith can make one. A smith that lacks
      // its own tool cannot, so with no other smith and none lying free that building can never be staffed.
      const tool = shortage.slice(5), spare = free(o, tool) > 0
      const makers = mine.filter(m => {
        if (m.phase !== 'active' || m.id === b.id) return false
        const work = ruleById(o.rules, m.type)?.workflow
        return work?.kind === 'craft' && work.choices.includes(tool)
      })
      // A known smith, a loose hammer, or a reusable worker is a bootstrap route; an absent smith alone is not.
      const later = capacity.forge || capacity.people.some(s => s.profession === (b.phase === 'active' ? ruleById(o.rules, b.type)?.worker : b.phase === 'leveling' ? 'digger' : 'builder'))
      found.push({ kind: 'tool', building: b.id, detail: `needs ${tool}`, recovery: !spare && capacity.forge && makers.length && !urgent.has(tool) ? { type: 'urgent-tool', tool } : null, recoverable: hasPeople && (spare || makers.some(m => m.worker) || later) })
      urgent.add(tool)
    }
    else if (shortage === 'food') found.push({ kind: 'food', building: b.id, detail: capacity.food ? 'miners have no food' : 'no food or staffed producer can bootstrap food production', recovery: null, recoverable: capacity.food && hasPeople })
    else if (shortage === 'carriers' || shortage === 'settlers') found.push({ kind: 'population', building: b.id, detail: shortage === 'carriers' ? 'too few carriers to spare' : 'no free settlers', recovery: null, recoverable: hasPeople })
    else if (shortage === 'output-full') found.push({ kind: 'delivery', building: b.id, detail: 'doorstep full', recovery: null, recoverable: capacity.carry })
    else if ((shortage === 'no-resources' || shortage === 'exhausted') && HARVESTERS.has(b.type)) {
      // Keep the cleared hut while a nearby forester finishes construction and
      // replants. Demolishing it can let saplings occupy its rebuilding site.
      const rule = ruleById(o.rules, b.type)
      const harvest = rule?.workflow
      const waits = b.type === 'woodcutter' && harvest?.kind === 'harvest' && mine.some(f => {
        const planting = ruleById(o.rules, f.type)?.workflow
        return f.type === 'forester' && !f.suspended && planting?.kind === 'plant'
          && distance(b.workArea, f.workArea) <= harvest.radius + planting.radius
      })
      found.push({ kind: 'exhausted', building: b.id, detail: `${rule?.name ?? b.type} has nothing left to work`, recovery: waits ? null : { type: 'demolish', building: b.id }, recoverable: true })
    }
  }
  // Building materials: planks come only from a sawmill fed by woodcutters, and both cost planks to build.
  const planks = free(o, 'plank'), logs = free(o, 'log'), [num, den] = o.rules.demolition.refundFraction
  const wood = active('sawmill') && (logs > 0 || active('woodcutter'))
  if (!wood) {
    const missing = ['sawmill', ...(logs > 0 ? [] : ['woodcutter'])].filter(t => !active(t))
    const need = missing.reduce((n, t) => n + Math.max(0, (ruleById(o.rules, t)?.cost.plank ?? 0) - stocked(o, t)), 0)
    // Refunds: half the cost of active buildings, everything already delivered to unfinished sites.
    // The wood chain itself, the castle and military buildings are never torn down for planks.
    const spare = mine.filter(b => !['castle', 'woodcutter', 'forester', 'sawmill'].includes(b.type) && !ruleById(o.rules, b.type)?.military)
      .map(b => ({ id: b.id, planks: b.phase === 'active' ? Math.floor((ruleById(o.rules, b.type)?.cost.plank ?? 0) * num / den) : constructionPlanks(o, b.id) }))
      .filter(b => b.planks > 0).sort((a, b) => b.planks - a.planks || a.id - b.id)
    if (planks >= need) { /* Enough planks: the build policy places the missing producer. */ }
    else if (planks + spare.reduce((n, b) => n + b.planks, 0) >= need) found.push({ kind: 'materials', building: spare[0]!.id, detail: `${need} planks needed for ${missing.join(' and ')}; tearing down for its refund`, recovery: { type: 'demolish', building: spare[0]!.id }, recoverable: true })
    else found.push({ kind: 'materials', building: 0, detail: `${need} planks needed for ${missing.join(' and ')} and no planks, logs or refunds remain`, recovery: null, recoverable: false })
  }
  // A finite granite patch can run out while the site limit is occupied by
  // buildings waiting for stone. Recover a real bootstrap budget before
  // ordering more sites. Only observed own or neutral granite establishes this route.
  const stoneCost = ruleById(o.rules, 'stonecutter')?.cost.stone ?? 0
  if (!own(o, 'stonecutter') && find(o, t => o.object(t) === 'stone', 1, { neutral: true }).length && free(o, 'stone') < stoneCost) {
    const spare = mine.filter(b => b.phase === 'active' && !['castle', 'woodcutter', 'forester', 'sawmill'].includes(b.type) && !ruleById(o.rules, b.type)?.military)
      .map(b => ({ id: b.id, stone: Math.floor((ruleById(o.rules, b.type)?.cost.stone ?? 0) * num / den) }))
      .filter(b => b.stone > 0).sort((a, b) => b.stone - a.stone || a.id - b.id)
    const recoverable = free(o, 'stone') + spare.reduce((n, b) => n + b.stone, 0) >= stoneCost
    found.push({ kind: 'materials', material: 'stone', building: recoverable ? spare[0]!.id : 0,
      detail: `${stoneCost} stone needed to restore stone production from known granite`,
      recovery: recoverable ? { type: 'demolish', building: spare[0]!.id } : null, recoverable })
  }
  return found
}
/** Planks already delivered to the computer's own unfinished sites of a type. */
function stocked(o: Observation, type: string): number {
  let total = 0
  const buildings = o.view.buildings, player = o.player
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner === player && b.type === type && b.phase !== 'active') total += constructionPlanks(o, b.id)
  }
  return total
}
function constructionPlanks(o: Observation, building: number): number {
  let total = 0
  const stacks = o.view.stacks
  for (let i = 0; i < stacks.length; i++) {
    const st = stacks[i]!
    if (st.building === building && st.role === 'construction' && st.good === 'plank') total += st.amount
  }
  return total
}

/**
 * Declared military difficulty: how many soldiers the computer gathers before it
 * attacks a military building it can see, and how often it sends a scout toward
 * land it has not explored. Engineering choices, not the original AI (S3-072).
 */
export interface MilitaryPolicy {
  attackAt: number, scoutEvery: number, scoutParty?: number
  /** A party that has reached the edge it was sent to marches on along the same heading until the heading turns. */
  march?: boolean
  siege?: boolean
  religion?: boolean
}

/** Optional buildings must leave enough stock for existing sites and material recovery. */
function canExpand(o: Observation, plan: string[]): boolean {
  let needPlank = 0, needStone = 0
  const buildings = o.view.buildings, player = o.player, rules = o.rules
  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i]!
    if (b.owner !== player || b.phase === 'active') continue
    const cost = ruleById(rules, b.type)!.cost
    needPlank += cost.plank ?? 0
    needStone += cost.stone ?? 0
  }
  for (let i = 0; i < plan.length; i++) {
    const cost = ruleById(rules, plan[i]!)!.cost
    needPlank += cost.plank ?? 0
    needStone += cost.stone ?? 0
  }
  return offered(o, 'plank') >= PLANK_RESERVE + needPlank && offered(o, 'stone') >= needStone + 4
}

function clinicPlan(o: Observation): Want[] {
  if (!o.clinic?.canOrder || o.clinic.huts.length || !o.clinic.wounded.length) return []
  const rule = o.rules.buildings.find(b => b.heal)
  const keep = homeKeep(o)
  if (!rule || !keep || !canExpand(o, [rule.id])) return []
  const trained = o.view.settlers.some(s => s.owner === o.player && s.profession === rule.worker && !s.aboard)
  if (!trained && (o.spareCarriers ?? 1) < 1) return []
  // A landing party on another island cannot reach a healer at home.
  if (!o.clinic.wounded.some(s => s.field && o.reachable(s.id).has(keep.door))) return []
  return [{ building: rule.id, count: 1, near: home }]
}

/** Fund temples from available goods after allowing for unfinished sites and timber recovery. */
function templePlan(o: Observation): Want[] {
  const faith = o.rules.religion
  if (!o.rules.priestOrders || !faith || !o.civilization) return []
  const drink = faith.offerings?.[o.civilization] ?? faith.offering
  const small = own(o, 'small-temple'), large = own(o, 'large-temple')
  const supply = o.view.stacks.reduce((n, stack) => n + (stack.owner === o.player && stack.good === drink && stack.role === 'input' ? stack.amount : 0), offered(o, drink))
  const plan: string[] = []
  if (!hasProducer(o, drink) && !supply) {
    // Expand the drink chain only once recruits have a barracks. Existing
    // food, water and coal production can supply the processors.
    if (!o.view.buildings.some(b => b.owner === o.player && b.type === 'barracks' && b.phase === 'active')) return []
    const supplied = (good: string) => offered(o, good) >= 2 || hasProducer(o, good, 'active')
    if (drink === 'wine') plan.push('winery')
    else if (drink === 'keg' && supplied('grain') && supplied('water')) plan.push('brewery')
    else if (drink === 'liquor' && supplied('coal')) {
      if (!supplied('rice') && !own(o, 'rice-farm')) {
        if (!offered(o, 'scythe') && !o.view.settlers.some(s => s.owner === o.player && s.profession === 'rice-farmer' && !s.busy)) return []
        plan.push('rice-farm')
      }
      plan.push('distillery')
    }
    else if (drink === 'mead' && supplied('water')) {
      if (!supplied('honey') && !own(o, 'beekeeper')) plan.push('beekeeper')
      plan.push('mead-brewery')
    }
    else return []
  }
  if (!small) plan.push('small-temple')
  if (!large) plan.push('large-temple')
  const next = plan[0]
  if (!next || own(o, next)) return []
  if (!canExpand(o, plan)) return []
  if (next === 'winery') {
    const anchors = find(o, NEEDS.winery!(o))
    if (!anchors.length) return []
    return [{ building: next, count: 1, near: () => anchors }]
  }
  return [{ building: next, count: 1, near: home }]
}

/** Weapons, a barracks and storage for the new goods, after the economy that feeds them. */
const ARMS: Want[] = [
  { building: 'weaponsmith', count: 1, near: holdings, when: (_o, have) => have('iron-smelter') > 0 && have('toolsmith') > 0 },
  { building: 'barracks', count: 1, near: holdings, when: (_o, have) => have('weaponsmith') > 0 },
]
const MILITARY_STORED = ['spear', 'bow']

/** Commit to a workshop only with eyes on a hostile fort and enough
 * unreserved stock for construction, the engine and the first engagement.
 * Stone and iron can serve two purposes, so budget them together. */
function siegeWorkshop(o: Observation): Want[] {
  if (!o.civilization || !o.rules.siegeSupply) return []
  const hall = o.rules.buildings.find(b => b.siege && (!b.civilizations || b.civilizations.includes(o.civilization!)))
  if (!hall?.siege || own(o, hall.id) || o.view.siege?.some(e => e.owner === o.player)) return []
  const target = o.view.buildings.find(b => atWar(o, b.owner) && b.phase === 'active' && ruleById(o.rules, b.type)?.military)
  if (!target) return []
  const hp = target.health ?? structuralHealth(ruleById(o.rules, target.type)!)
  const { ammoGood, ammoPerGood, damage, buildInputs } = hall.siege
  const cost = { ...hall.cost }
  for (const good in buildInputs) cost[good] = (cost[good] ?? 0) + buildInputs[good]!
  cost[ammoGood] = (cost[ammoGood] ?? 0) + Math.ceil(hp / (damage * ammoPerGood))
  for (const g in cost) if (offered(o, g) < cost[g]!) return []
  return [{ building: hall.id, count: 1, near: home }]
}

/**
 * Military decisions from the observation alone: recruit automatically once a
 * barracks stands, meet visible enemy soldiers on its own land, scout toward
 * unexplored land, and attack the nearest enemy military building it can see
 * once its army is large enough. Every decision is an ordinary command.
 */
const relation = (o: Observation, other: number): 'war' | 'peace' | 'ally' => o.view.diplomacy?.[o.player < other ? `${o.player}:${other}` : `${other}:${o.player}`] ?? 'war'
/** Only a player at war is fought: the engine refuses an attack on anyone else. */
const atWar = (o: Observation, other: number): boolean => other !== o.player && relation(o, other) === 'war'

/**
 * Answers the peace and alliance offers a computer player has received. It makes peace while it is not strong
 * enough to attack, and joins an alliance only with a player it is already at peace with while it sees another
 * player it is still at war with. It never offers first. An engineering policy: the original's computer players are not observed.
 */
export function diplomacyOrders(o: Observation, policy?: MilitaryPolicy): Order[] {
  const received = o.view.diplomacyOffers?.received
  if (!received) return []
  const keys = Object.keys(received)
  if (!keys.length) return []
  const orders: Order[] = []
  let soldiers = 0
  for (let i = 0; i < o.view.settlers.length; i++) {
    const s = o.view.settlers[i]!
    if (s.owner === o.player && s.rank !== undefined) soldiers++
  }
  // The players it knows of are those whose buildings or settlers it sees.
  const known = new Set<number>()
  for (let i = 0; i < o.view.buildings.length; i++) known.add(o.view.buildings[i]!.owner)
  for (let i = 0; i < o.view.settlers.length; i++) known.add(o.view.settlers[i]!.owner)
  const sorted = keys.map(Number).sort((a, b) => a - b)
  for (let i = 0; i < sorted.length; i++) {
    const from = sorted[i]!
    const now = relation(o, from)
    if (now === 'war' && (!policy || soldiers < policy.attackAt)) orders.push({ type: 'diplomacy', target: from, status: 'peace' })
    else if (now === 'peace' && received[from] === 'ally') {
      let otherEnemy = false
      for (const p of known) if (p !== from && atWar(o, p)) { otherEnemy = true; break }
      if (otherEnemy) orders.push({ type: 'diplomacy', target: from, status: 'ally' })
    }
  }
  return orders
}

/** Reserve at most one new patient per decision. The command chooses a hut,
 * so a later patient must wait for the actual reservation to be visible.
 * Soldiers still in combat withdraw only when down to a third of their health. */
function fieldPatient(o: Observation): number | undefined {
  const clinic = o.clinic
  if (!clinic?.canOrder || !clinic.wounded.length) return
  const spots = clinic.huts.filter(h => h.staffed && !h.patient).flatMap(h => [h.spot, ...neighbours(o, h.spot)])
  if (!spots.length) return
  const bMap = terrainGroupsOf(o.rules).buildingById
  const enemies = o.view.settlers.filter(s => s.rank !== undefined && atWar(o, s.owner) && !s.inside)
  const forts = o.view.buildings.filter(b => atWar(o, b.owner) && b.phase === 'active' && bMap.get(b.type)?.garrison)
  for (const s of clinic.wounded) {
    if (!s.field || s.treatment) continue
    if (s.health * 3 > s.full && (enemies.some(e => distance(s, e) <= 6) || forts.some(b => distance(s, b) <= 6))) continue
    const land = o.reachable(s.id)
    if (spots.some(t => land.has(t))) return s.id
  }
}

export function militaryOrders(o: Observation, policy: MilitaryPolicy): Order[] {
  const orders: Order[] = [], { view } = o
  const at = (p: Point): number => indexOf(o, p.x, p.y)
  if (own(o, 'barracks') > 0 && !o.settings.recruit?.automatic) orders.push({ type: 'settings', settings: { recruitAutomatic: true } })
  const patient = fieldPatient(o)
  const recovering = new Set(o.clinic?.wounded.filter(s => s.treatment).map(s => s.id))
  if (patient !== undefined) {
    orders.push({ type: 'seek-healing', soldier: patient })
    recovering.add(patient)
  }
  const mine = view.settlers.filter(s => s.owner === o.player && s.rank !== undefined && !s.aboard && !recovering.has(s.id))
  if (!mine.length) return orders
  // Leave the same last troop that an ID-ordered group command would keep.
  // A soldier inside another workplace, such as a healer's hut, cannot leave
  // through the military garrison command either.
  const garrisons = new Set(view.buildings.filter(b => b.owner === o.player && b.garrison !== undefined).map(b => b.id))
  const guards = new Map<number, number>()
  for (const s of mine) if (s.inside && garrisons.has(s.inside)) guards.set(s.inside, Math.max(guards.get(s.inside) ?? 0, s.id))
  const movable = mine.filter(s => !s.inside || (guards.has(s.inside) && guards.get(s.inside) !== s.id))
  if (!movable.length) return orders
  const outside = movable.filter(s => !s.inside), ready = outside.filter(s => s.action !== 'walking')
  const center = home(o)[0] ?? { x: mine[0]!.x, y: mine[0]!.y }
  // Defence: enemy soldiers seen on its own land are met where they stand.
  const intruders = view.settlers.filter(s => atWar(o, s.owner) && s.rank !== undefined && !s.inside && view.owner[at(s)] === o.player)
    .sort((a, b) => distance(a, center) - distance(b, center) || a.id - b.id)
  // Soldiers standing ready go first; otherwise garrisons send all but their last soldier.
  if (intruders.length) { orders.push({ type: 'move-soldiers', soldiers: (ready.length ? ready : movable).map(s => s.id), x: intruders[0]!.x, y: intruders[0]!.y }); return orders }
  // Attack: only buildings the player currently sees are in its view at all.
  const rules = terrainGroupsOf(o.rules).buildingById
  const targets = view.buildings.filter(b => atWar(o, b.owner) && b.phase === 'active' && rules.get(b.type)?.garrison)
    .sort((a, b) => distance(a, center) - distance(b, center) || a.id - b.id)
  if (targets.length && mine.length >= policy.attackAt) { orders.push({ type: 'attack', soldiers: movable.map(s => s.id), building: targets[0]!.id }); return orders }
  // A previously spotted enemy fort under fog cannot be attacked directly until
  // re-sighted. March a ready attack force toward the remembered fort's position
  // to bring it back into view rather than idling once the island is explored.
  if (!targets.length && mine.length >= policy.attackAt && view.remembered?.buildings.length) {
    const rememberedForts = view.remembered.buildings
      .filter(b => atWar(o, b.owner) && b.phase === 'active' && rules.get(b.type)?.garrison)
      .sort((a, b) => distance(a, center) - distance(b, center) || a.id - b.id)
    if (rememberedForts.length && !movable.some(s => s.action === 'walking')) {
      for (const fort of rememberedForts) {
        const checked: ReadonlySet<number>[] = []
        for (const candidate of movable) {
          if (checked.some(region => region.has(at(candidate)))) continue
          const region = o.reachable(candidate.id)
          checked.push(region)
          const rule = rules.get(fort.type)!
          const door = indexOf(o, fort.x + rule.door[0], fort.y + rule.door[1])
          let bestTile = region.has(door) ? door : -1
          if (bestTile < 0) {
            let bestDist = Infinity
            for (const tile of region) {
              const d = distance(pointOf(o, tile), fort)
              if (d < bestDist || (d === bestDist && tile < bestTile)) { bestDist = d; bestTile = tile }
            }
          }
          if (bestTile >= 0 && bestTile !== at(candidate)) {
            const soldiers = movable.filter(s => region.has(at(s))).map(s => s.id)
            const dest = pointOf(o, bestTile)
            orders.push({ type: 'move-soldiers', soldiers, x: dest.x, y: dest.y })
            return orders
          }
        }
      }
    }
  }
  // Scouting: the declared party approaches reachable explored frontier in a direction that turns with time.
  // A party that has reached the edge it was sent to marches on along the same heading, instead of standing there
  // until the heading turns: one leg only reveals a soldier's sight, and a rival across a large map was never found.
  // It marches for a player that has someone to find: relations it knows of that are all peaceful leave it at home.
  const relations = Object.entries(view.diplomacy ?? {}).filter(([pair]) => pair.split(':').includes(String(o.player))).map(([, status]) => status)
  const seeking = policy.march === true && (!relations.length || relations.includes('war'))
  const afield = new Set(seeking ? ready.filter(s => view.owner[at(s)] !== o.player).map(s => s.id) : [])
  if (!targets.length && (view.tick % policy.scoutEvery < (o.interval ?? 1) || afield.size > 0)) {
    const readyIds = new Set(ready.map(s => s.id))
    const available = movable.slice().sort((a, b) => Number(!afield.has(a.id)) - Number(!afield.has(b.id)) || Number(!readyIds.has(a.id)) - Number(!readyIds.has(b.id)) || a.id - b.id)
    const party = available.slice(0, mine.length >= policy.attackAt ? Math.max(1, Math.min(available.length, policy.scoutParty ?? 1)) : 1)
    const unknownOnRay = ([dx, dy]: readonly [number, number]): Point | null => {
      for (let step = 1; step < Math.max(o.width, o.height); step++) {
        const x = center.x + dx * step, y = center.y + dy * step
        if (x < 0 || y < 0 || x >= o.width || y >= o.height) break
        if (!o.explored(indexOf(o, x, y))) return { x, y }
      }
      return null
    }
    const ray = unknownOnRay(DIRECTIONS[Math.floor(view.tick / policy.scoutEvery) % 6]!)
    // A ray supplies direction only. Its first unseen tile may lie inside a
    // building or beyond impassable ground. March to a known reachable edge
    // so exploration never depends on the hidden destination being usable.
    const { explored, width: w, height: h } = o, totalTiles = w * h
    const customExp = !defaultExploredFns.has(explored)
    const expLayer = o.view.explored
    const expWords = !customExp ? wordsOf(expLayer) : null
    if (frontierTileScratch.length < totalTiles) frontierTileScratch = new Int32Array(totalTiles)
    let frontierLen = 0
    if (!customExp) {
      const wMinus1 = w - 1, hMinus1 = h - 1
      const d0 = DIR_DX[0] + DIR_DY[0] * w, d1 = DIR_DX[1] + DIR_DY[1] * w, d2 = DIR_DX[2] + DIR_DY[2] * w
      const d3 = DIR_DX[3] + DIR_DY[3] * w, d4 = DIR_DX[4] + DIR_DY[4] * w, d5 = DIR_DX[5] + DIR_DY[5] * w
      for (let tile = 0; tile < totalTiles; tile++) {
        if (expWords && (tile & 3) === 0) {
          while (tile + 4 <= totalTiles && expWords[tile >> 2] === 0) tile += 4
          if (tile >= totalTiles) break
        }
        if (expLayer[tile] !== 1) continue
        const y = (tile / w) | 0, x = tile - y * w
        let isEdge = false
        if (x > 0 && x < wMinus1 && y > 0 && y < hMinus1) {
          isEdge = expLayer[tile + d0] === 0 || expLayer[tile + d1] === 0 || expLayer[tile + d2] === 0
            || expLayer[tile + d3] === 0 || expLayer[tile + d4] === 0 || expLayer[tile + d5] === 0
        }
        else {
          for (let di = 0; di < 6; di++) {
            const nx = x + DIR_DX[di]!, ny = y + DIR_DY[di]!
            if (nx >= 0 && ny >= 0 && nx < w && ny < h && expLayer[ny * w + nx] === 0) { isEdge = true; break }
          }
        }
        if (isEdge) frontierTileScratch[frontierLen++] = tile
      }
    }
    else {
      for (let tile = 0; tile < totalTiles; tile++) {
        if (!explored(tile)) continue
        if (hasMatchingNeighbour(w, h, tile, next => !explored(next))) frontierTileScratch[frontierLen++] = tile
      }
    }
    const checked: ReadonlySet<number>[] = []
    const rayTarget = ray ?? center, rx = rayTarget.x, ry = rayTarget.y
    for (const candidate of available) {
      if (!frontierLen || checked.some(region => region.has(at(candidate)))) continue
      const region = o.reachable(candidate.id)
      const candTile = at(candidate), cx = candidate.x, cy = candidate.y
      let bestTile = -1
      let bestD1 = Infinity, bestD2 = Infinity
      for (let fi = 0; fi < frontierLen; fi++) {
        const tile = frontierTileScratch[fi]!
        if (tile === candTile || !region.has(tile)) continue
        const py = (tile / w) | 0, px = tile - py * w
        const dx1 = px - rx, dy1 = py - ry
        const d1 = dx1 * dy1 >= 0 ? Math.max(Math.abs(dx1), Math.abs(dy1)) : Math.abs(dx1) + Math.abs(dy1)
        if (d1 > bestD1) continue
        const dx2 = px - cx, dy2 = py - cy
        const d2 = dx2 * dy2 >= 0 ? Math.max(Math.abs(dx2), Math.abs(dy2)) : Math.abs(dx2) + Math.abs(dy2)
        if (d1 < bestD1 || d2 < bestD2 || (d2 === bestD2 && tile < bestTile)) {
          bestD1 = d1; bestD2 = d2; bestTile = tile
        }
      }
      if (bestTile >= 0) {
        const py = (bestTile / w) | 0, px = bestTile - py * w
        const escort = party.filter(s => region.has(at(s)))
        const soldiers = [candidate.id, ...escort.filter(s => s.id !== candidate.id).map(s => s.id)].slice(0, party.length)
        orders.push({ type: 'move-soldiers', soldiers, x: px, y: py }); break
      }
      checked.push(region)
    }
  }
  return orders
}

/** Prefer sites covering enough surveyed ore for the whole race. A geologist can
 * temporarily block the best site while finishing a survey, so wait for it. */
export function surveyedMineSite(o: Observation, type: string, target: number): Point | null {
  const work = o.rules.buildings.find(b => b.id === type)?.workflow
  if (work?.kind !== 'extract') return null
  const known = o.view.signs.filter(sign => sign.good === work.resource && sign.amount > 0 && sign.until > o.view.tick && o.explored(sign.tile) && o.view.owner[sign.tile] === o.player)
  const supply = new Map<number, number>()
  for (const sign of known) {
    for (const tile of area(o, pointOf(o, sign.tile), work.radius)) supply.set(tile, (supply.get(tile) ?? 0) + sign.amount)
  }
  const remaining = target - (o.view.goods.gold ?? 0) - (o.view.goods[work.resource] ?? 0)
  for (const [tile, amount] of [...supply].sort((a, b) => b[1] - a[1] || a[0] - b[0])) {
    if (amount < remaining) break
    const p = pointOf(o, tile)
    if (o.explored(tile) && mainland(o).has(tile) && !o.placement(type, p.x, p.y)) return p
  }
  return null
}

const GOLD_POLICY: Want[] = [
  { building: 'gold-mine', count: 1, near: o => signs(o, 'goldore') },
  { building: 'coal-mine', count: 1, near: o => signs(o, 'coal') },
  { building: 'gold-smelter', count: 1, near: home },
  { building: 'storage', count: 1, near: home },
]

/** Give the tower race five game minutes before resuming ordinary expansion,
 * so contested maps where nobody can claim enough land still see naval play. */
export const landOpening = (o: Observation): boolean => o.view.tick < 300 * o.rules.tickRate && !!o.view.mission?.objectives.some(goal => goal.id === `land-p${o.player}` && goal.status === 'open')

/** Estimate new land on a four-tile grid. Unseen ground is a prospect unless
 * one of our forts already covers it. A tower can claim far beyond its sight. */
export function landRaceTower(o: Observation, tower: BuildingRule): Point | null {
  const keep = homeKeep(o)
  if (!tower.territory || !keep) return null
  const forts = o.view.buildings.filter(b => b.owner === o.player)
    .map(b => ({ b, rule: o.rules.buildings.find(r => r.id === b.type)! })).filter(f => f.rule.territory)
  const prospects = new Uint8Array(o.width * o.height)
  for (let y = 2; y < o.height; y += 4) {
    for (let x = 2; x < o.width; x += 4) {
      const tile = indexOf(o, x, y)
      if (o.explored(tile) ? o.view.owner[tile] === 0 : !forts.some(f => holds(f.rule, f.b, { x, y }))) prospects[tile] = 1
    }
  }
  const candidates: { at: Point, gain: number }[] = []
  const required = [...tower.footprint, ...tower.protected, ...(tower.groundBorder ?? [])]
  const radius = tower.territoryReach === undefined ? tower.territory : Math.ceil(Math.sqrt(tower.territoryReach * 4 / 3))
  const firstSample = (n: number): number => 2 + 4 * Math.max(0, Math.ceil((n - radius - 2) / 4))
  for (const tile of mainland(o)) {
    if (o.view.owner[tile] !== o.player) continue
    const at = pointOf(o, tile)
    if (!required.every(([dx, dy]) => inside(o, at.x + dx, at.y + dy) && o.view.visible[indexOf(o, at.x + dx, at.y + dy)])) continue
    let gain = 0
    for (let y = firstSample(at.y); y <= at.y + radius && y < o.height; y += 4) {
      for (let x = firstSample(at.x); x <= at.x + radius && x < o.width; x += 4) {
        if (prospects[indexOf(o, x, y)] && holds(tower, at, { x, y })) gain++
      }
    }
    if (gain) candidates.push({ at, gain })
  }
  candidates.sort((a, b) => b.gain - a.gain || distance(a.at, keep) - distance(b.at, keep))
  return candidates.find(({ at }) => !o.placement(tower.id, at.x, at.y))?.at ?? null
}

const goldObjective = (o: Observation): boolean => !!o.view.mission?.objectives.some(goal => goal.id === `gold-p${o.player}` && goal.status === 'open')

/** Give the race one survey lifetime before expanding the economy. This
 * bounds the opening even on older maps without guaranteed gold deposits. */
export function goldOpening(o: Observation): boolean {
  if (!goldObjective(o) || o.view.tick >= o.rules.survey.signTicks) return false
  const sites = GOLD_POLICY.filter(w => !own(o, w.building))
  return ['plank', 'stone'].every(good => {
    const cost = sites.reduce((sum, w) => sum + (o.rules.buildings.find(b => b.id === w.building)?.cost[good] ?? 0), 0)
    return (o.view.goods[good] ?? 0) >= cost
  })
}

/**
 * An economic computer player: at most two construction sites at a time, built
 * in policy order near the resources it has seen. One geologist surveys
 * known mountains and unexplored frontiers, two in a gold race. Difficulty is this declared policy and cadence.
 */
export function economicAI(player: number, options: { interval?: number, maxSites?: number, military?: MilitaryPolicy } = {}): EconomicAI {
  const interval = options.interval ?? 80, maxSites = options.maxSites ?? 2
  const normal = options.military ? [...POLICY, ...ARMS] : POLICY, stored = options.military ? [...STORED, ...MILITARY_STORED] : STORED
  // Decisions derive only from the observation, never from memory, so a restored game decides the same way.
  const ai: EconomicAI = {
    player, interval, results: [], diagnosis: [],
    decide(o) {
      const orders: Order[] = diplomacyOrders(o, options.military)
      const racing = goldOpening(o), gold = goldObjective(o)
      const policy = gold ? [...GOLD_POLICY, ...normal] : normal
      // Deadlock recovery comes first: each diagnosis gives at most one ordinary command.
      // While all race materials are on hand, keep them for the chain
      // instead of tearing down a mine to finance a redundant sawmill.
      const diagnosis = diagnose(o).filter(d => !racing || d.kind !== 'materials')
      ai.diagnosis = diagnosis
      const turned = new Set<number>()
      // A forester can plant beyond its woodcutter's reach. Then one has no room left to plant and the other has
      // nothing to fell, for good, and no planks come to build anything else. The woodcutter is turned toward the
      // trees that forester has grown, as a player would move its working area.
      const foresters = o.view.buildings.filter(f => f.owner === o.player && f.phase === 'active' && !f.suspended && f.type === 'forester' && ruleById(o.rules, f.type)?.workflow.kind === 'plant')
      for (const b of o.view.buildings.filter(b => b.owner === o.player && !b.suspended && b.phase === 'active' && ['no-resources', 'exhausted'].includes(b.shortage ?? ''))) {
        const work = ruleById(o.rules, b.type)?.workflow
        if (work?.kind !== 'harvest' || !foresters.length) continue
        const stands = (t: number): boolean => o.object(t) === work.object && o.view.owner[t] === o.player
        if (area(o, b.workArea, work.radius).some(stands)) continue
        const grown = new Set(foresters.flatMap((f) => {
          const planting = ruleById(o.rules, f.type)!.workflow
          return planting.kind === 'plant' ? area(o, f.workArea, planting.radius).filter(stands) : []
        }))
        const target = find(o, t => grown.has(t), 1, { near: b, maxDist: work.radius * 3 })[0]
        if (target) { orders.push({ type: 'work-area', building: b.id, ...target }); turned.add(b.id) }
      }
      const demolishing = new Set<number>()
      for (const d of diagnosis) {
        const recovery = d.recovery
        if (!recovery) continue
        // Multiple shortages can be solved by the same real refund. Keep
        // every diagnosis, but tear each building down only once per batch.
        if (recovery.type === 'demolish') {
          if (demolishing.has(recovery.building) || turned.has(recovery.building)) continue
          demolishing.add(recovery.building)
        }
        orders.push(recovery)
      }
      // A charcoal maker burns five planks a piece and takes them as fast as the sawmill makes them: a yard, a
      // landing dock and every new site then wait on planks for the rest of the game. It is stood down while few
      // planks are free and set to work again once a stock has built up, as a player would pause it.
      const freePlanks = free(o, 'plank')
      for (const b of o.view.buildings.filter(b => b.owner === o.player && b.phase === 'active' && !demolishing.has(b.id))) {
        const work = ruleById(o.rules, b.type)?.workflow
        if (work?.kind !== 'process' || !((work.inputs.plank ?? 0) > 0) || !((work.outputs.coal ?? 0) > 0)) continue
        // A sawmill with a full doorstep has planks nobody else is taking: waiting for a larger stock then would
        // be waiting for ever, with every woodcutter and the sawmill standing still.
        const unwanted = o.view.buildings.some(mill => mill.owner === o.player && mill.phase === 'active' && mill.shortage === 'output-full' && (ruleById(o.rules, mill.type)?.outputs.plank ?? 0) > 0)
        if (!b.suspended && freePlanks < PLANK_RESERVE && !unwanted) orders.push({ type: 'suspend', building: b.id, suspended: true })
        else if (b.suspended && (freePlanks >= PLANK_RESERVE * 2 || unwanted)) orders.push({ type: 'suspend', building: b.id, suspended: false })
      }
      for (const farm of o.view.buildings) {
        if (farm.owner !== o.player || farm.type !== 'grain-farm' || farm.shortage !== 'no-space'
          || farm.suspended || demolishing.has(farm.id)) continue
        const field = grainField(o, farm)
        if (field) orders.push({ type: 'work-area', building: farm.id, ...field })
      }
      // Extraction may use a shifted working area, just as the player's
      // ordinary control allows. A legal site need not sit on the river bank.
      for (const b of o.view.buildings.filter(b => b.owner === o.player && !b.suspended)) {
        const work = ruleById(o.rules, b.type)?.workflow
        if (work?.kind !== 'extract' || work.food || !NEEDS[b.type]) continue
        const matches = waterSource(o, work.resource === 'water' ? 'river' : 'sea', true)
        if (area(o, b.workArea, work.radius).some(matches)) continue
        const target = find(o, matches, 1, { near: b, neutral: true, maxDist: work.radius * 3 })[0]
        if (target) orders.push({ type: 'work-area', building: b.id, ...target })
      }
      const hungry = diagnosis.some(d => d.kind === 'food'), shortHanded = diagnosis.some(d => d.kind === 'population'), blockedDelivery = diagnosis.some(d => d.kind === 'delivery')
      const food = hungry ? mineFoodPlan(o) : []
      const seekWater = hungry && !food.length && !own(o, 'fisher') && !racing
      const sites = o.view.buildings.filter(b => b.owner === o.player && b.phase !== 'active').length
      // Survey for coal and the ore the objective needs. Reuse idle geologists before spending more hammers.
      const geologists = o.view.settlers.filter(s => s.owner === o.player && s.profession === 'geologist')
      const readyGeologist = geologists.find(s => !s.inside && !s.cargo && s.action !== 'walking' && (!s.busy || s.diagnostic === 'duty complete'))
      const idle = readyGeologist !== undefined
      const surveyedTiles = new Set(o.view.signs.map(sign => sign.tile))
      const missing = (gold && (!own(o, 'coal-mine') || !own(o, 'gold-mine')))
        || (!racing && ['coal', 'ironore'].some(good => !o.view.signs.some(sign => sign.good === good && sign.amount > 0)))
      // A hammer a building is waiting for is not taken for a geologist: count unstaffed buildings whose worker uses one.
      const { tools, workers, blockedIds: blocked, walkableIds: walkable } = aiStaticRules(o.rules)
      const awaited = o.view.buildings.filter(b => b.owner === o.player && !b.worker && (b.phase !== 'active' || tools.get(workers.get(b.type) ?? '') === 'hammer')).length
      const surveyReady = racing ? idle || (geologists.length < 2 && offered(o, 'hammer') > awaited)
        : o.view.buildings.some(b => b.owner === o.player && b.type === 'sawmill' && b.phase === 'active') && (geologists.length === 0 ? offered(o, 'hammer') > awaited : idle)
      const idleCarriers = o.view.settlers.filter(s => s.owner === o.player && s.profession === 'carrier' && !s.inside && !s.cargo && !s.busy && (o.spareCarriers === undefined || !s.aboard)).length
      const canTrain = o.spareCarriers === undefined ? idleCarriers - Math.ceil(o.view.population * o.settings.carrierRatio / 100) : Math.min(idleCarriers, o.spareCarriers)
      if (!diagnosis.some(d => d.recovery?.type === 'dismiss' || d.recovery?.type === 'geologist') && (missing || seekWater) && surveyReady && (o.spareCarriers === undefined || idle || canTrain > 0)) {
        const occupied = new Set<number>()
        for (let bi = 0; bi < o.view.buildings.length; bi++) {
          const b = o.view.buildings[bi]!
          const fp = ruleById(o.rules, b.type)!.footprint
          for (let fi = 0; fi < fp.length; fi++) {
            const off = fp[fi]!
            occupied.add((b.y + off[1]) * o.width + b.x + off[0])
          }
        }
        // Only on land joined to the castle: a survey ordered across water took a colony's settler and its hammer.
        const mountainTerrain = terrainPredicate(o, 'mountain'), joined = mainland(o)
        const untested = (t: number): boolean => joined.has(t) && mountainTerrain(t) && !surveyedTiles.has(t) && !occupied.has(t) && !blocked.has(o.object(t) ?? '')
        const radius = o.rules.survey.radius
        // Cover separate patches of unsurveyed mountain with the two crews.
        const mountain = racing ? find(o, untested, o.width * o.height)
          .filter(p => geologists.every(s => !s.busy || distance(p, s) > 2 * radius))
          .map(p => ({ p, count: area(o, p, radius).filter(untested).length }))
          .sort((a, b) => b.count - a.count)[0]?.p
          : find(o, untested, 1, { near: readyGeologist, neutral: true })[0]
        const edge = find(o, t => joined.has(t) && walkable.has(o.terrain(t) ?? '') && !occupied.has(t) && !blocked.has(o.object(t) ?? '') && neighbours(o, t).some(next => !o.explored(next)), 1, { near: seekWater ? undefined : readyGeologist, neutral: true })[0]
        // Survey nearby mountains first, then reveal new land instead of cycling through distant expired signs.
        // Once the mines run out of meals, uncover the nearest unknown
        // ground around home, even if all required ores have been found.
        const target = mountain && (!seekWater || !edge) && (racing || !readyGeologist || !edge || o.view.signs.length === 0 || distance(mountain, readyGeologist) <= o.rules.visibility.settler) ? mountain : edge
        if (target) orders.push({ type: 'specialists', profession: 'geologist', ...target, count: 1 })
      }
      // Recovery: once goods can be stored, store materials and tools so full doorsteps do not stop production.
      const store = gold ? ['gold'] : stored
      if (own(o, 'storage') > 0 && store.some(g => !o.settings.stored.includes(g))) orders.push({ type: 'settings', settings: { stored: [...new Set([...o.settings.stored, ...store])] } })
      if (options.military) orders.push(...militaryOrders({ ...o, interval }, options.military))
      // Nothing can be built once materials are unrecoverable, so the computer orders no sites it cannot pay for.
      const capacity = recoveryCapacity(o)
      if (racing) {
        // The opening budget covers all four sites. Avoid spending the miners'
        // pickaxes on a quarry or their food on an iron mine in the meantime.
        if (sites < maxSites && capacity.build) {
          for (const want of GOLD_POLICY) {
            if (own(o, want.building)) continue
            const site = want.building.endsWith('-mine') ? surveyedMineSite(o, want.building, 20) : placeNear(o, want.building, want.near(o))
            if (site) { orders.push({ type: 'build', building: want.building, ...site }); break }
          }
        }
        return orders
      }
      const stoneRule = ruleById(o.rules, 'stonecutter')!
      const stoneWant = POLICY.find(w => w.building === 'stonecutter')!
      const stoneBudget = (stoneRule.cost.stone ?? 0) + o.view.buildings.filter(b => b.owner === o.player && b.phase !== 'active').reduce((n, b) => n + (ruleById(o.rules, b.type)?.cost.stone ?? 0), 0)
      // Keep the quarry's real budget even before granite is discovered.
      // Free piles can still be committed to existing sites, so conservatively
      // include those costs before promising stone to optional construction.
      const quarry = o.view.buildings.some(b => b.owner === o.player && b.type === 'stonecutter' && !demolishing.has(b.id))
      const canFund = (type: string): boolean => {
        const cost = ruleById(o.rules, type)?.cost.stone ?? 0
        return quarry || type === 'stonecutter' || cost === 0 || free(o, 'stone') >= stoneBudget + cost
      }
      const restoreStone = free(o, 'stone') <= stoneBudget && !own(o, 'stonecutter') && o.view.buildings.some(b => b.owner === o.player && b.type === 'sawmill' && b.phase === 'active')
        && free(o, 'plank') >= (stoneRule.cost.plank ?? 0) && find(o, t => o.object(t) === 'stone', 1, { neutral: true }).length > 0
      // Four economic turns before the first tower. Hard, normal and easy
      // therefore start looking at ticks 240, 480 and 960 respectively.
      if (landOpening(o) && o.view.tick >= 4 * interval && canFund('small-tower') && capacity.build && sites < maxSites) {
        if (o.view.buildings.some(b => b.owner === o.player && b.type === 'small-tower' && b.phase !== 'active' && !b.suspended)) return orders
        const tower = ruleById(o.rules, 'small-tower')
        if (tower && Object.entries(tower.cost).every(([good, count]) => offered(o, good) >= count)) {
          const site = landRaceTower(o, tower)
          if (site) return [...orders, { type: 'build', building: tower.id, ...site }]
        }
        // Reserve new production until a tower can be funded. With no site
        // available, fall through to scouting and the regular economy.
        else if (hasProducer(o, 'stone') && hasProducer(o, 'plank')) return orders
      }
      const pioneers = o.view.settlers.filter(s => s.owner === o.player && s.profession === 'pioneer')
      // The home frontier cannot call pioneers back from a landing party.
      const readyPioneer = pioneers.some(s => !s.inside && !s.cargo && s.action !== 'walking' && (!s.busy || s.diagnostic === 'duty complete') && mainland(o).has(indexOf(o, s.x, s.y)))
      const tool = o.rules.professions.find(p => p.id === 'pioneer')?.tool
      const surveyCrew = (o.spareCarriers === undefined ? geologists.length === 0 : !idle) && orders.some(command => command.type === 'specialists' && command.profession === 'geologist') ? 1 : 0
      const canEquip = pioneers.length === 0 && (tool === null || (typeof tool === 'string' && offered(o, tool) > 0))
        && canTrain > surveyCrew
      const nearCache = new Map<Want, Point[]>()
      const siteCache = new Map<Want, Point | null>()
      const anchorsOf = (want: Want): Point[] => {
        let cached = nearCache.get(want)
        if (!cached) { cached = want.near(o); nearCache.set(want, cached) }
        return cached
      }
      const siteFor = (want: Want): Point | null => {
        if (siteCache.has(want)) return siteCache.get(want)!
        const found = placeNear(o, want.building, anchorsOf(want))
        siteCache.set(want, found)
        return found
      }
      const frontier = (readyPioneer || canEquip) && !diagnosis.some(d => d.recovery?.type === 'dismiss') ? resourceFrontier(o, restoreStone ? [stoneWant] : [...food, ...policy], siteFor) : null
      if (frontier) orders.push({ type: 'specialists', profession: 'pioneer', ...frontier, count: 1 })
      if (diagnosis.some(d => d.material === 'stone' && d.recovery) || sites >= maxSites || !capacity.build || capacity.awaitingSmith || diagnosis.some(d => (d.kind === 'materials' || d.kind === 'population') && !d.recoverable)) return orders
      if (restoreStone) {
        const at = siteFor(stoneWant)
        if (at && free(o, 'stone') >= (stoneRule.cost.stone ?? 0)) orders.push({ type: 'build', building: 'stonecutter', ...at })
        return orders
      }
      const have = (type: string): number => own(o, type)
      const timber: Want[] = !o.view.buildings.some(b => b.owner === o.player && b.type === 'sawmill') && (have('woodcutter') > 0 || free(o, 'log') > 0) ? [{ building: 'sawmill', count: 1, near: home }] : []
      const ordered: Want[] = [
        ...timber,
        ...food,
        ...(blockedDelivery ? [{ building: 'storage', count: 1, near: holdings }] : []),
        ...(shortHanded ? [{ building: 'small-residence', count: 4, near: holdings }] : []),
        ...(options.military && !landOpening(o) ? clinicPlan(o) : []),
        ...(options.military?.siege && !racing && !landOpening(o) ? siegeWorkshop(o) : []),
        ...(options.military?.religion && !landOpening(o) ? templePlan(o) : []),
        ...policy,
      ]
      for (const want of ordered) {
        if (have(want.building) >= want.count || (want.when && !want.when(o, have))) continue
        const site = siteFor(want)
        if (site) {
          if (!canFund(want.building)) continue
          orders.push({ type: 'build', building: want.building, ...site }); break
        }
        const anchors = anchorsOf(want)
        // Recovery: a needed resource lies outside the border, so push the border toward it with a tower.
        const need = NEEDS[want.building]
        // Unknown resources are sought by towers in a fixed rotation of directions, which also widens sight.
        const center = home(o)[0]
        const rotation = [[1, 0], [1, 1], [0, 1], [-1, 0], [-1, -1], [0, -1]][have('small-tower') % 6]!
        const explore = center ? { x: Math.max(0, Math.min(o.width - 1, center.x + rotation[0]! * 30)), y: Math.max(0, Math.min(o.height - 1, center.y + rotation[1]! * 30)) } : undefined
        // Neutral harvest anchors may be known before any workplace fits on
        // owned land. They still need expansion, just as undiscovered resources do.
        const target = need ? !anchors.some(p => o.view.owner[indexOf(o, p.x, p.y)] === o.player) ? beyond(o, need(o))[0] ?? explore : undefined : anchors.length ? explore : undefined
        if (target && canFund('small-tower') && have('small-tower') < 4 && !o.view.buildings.some(b => b.owner === o.player && b.type === 'small-tower' && b.phase !== 'active')) {
          const tower = placeNear(o, 'small-tower', borderToward(o, target))
          if (tower) { orders.push({ type: 'build', building: 'small-tower', ...tower }); break }
        }
      }
      return orders
    },
  }
  return ai
}

/** Explored tiles outside the border that would serve a want, nearest the settlement first. */
function beyond(o: Observation, test: (t: number) => boolean): Point[] {
  const center = home(o)[0]
  if (!center) return []
  const found: Point[] = []
  for (const t of area({ width: o.width, height: o.height }, center, 40)) if (o.view.owner[t] !== o.player && test(t)) found.push({ x: t % o.width, y: Math.floor(t / o.width) })
  return found.sort((a, b) => distance(a, center) - distance(b, center) || a.y - b.y || a.x - b.x).slice(0, 3)
}
/** Owned tiles at the border nearest a target, where a tower would push the border toward it. */
function borderToward(o: Observation, target: Point): Point[] {
  const edge: Point[] = []
  for (const t of area({ width: o.width, height: o.height }, target, 40)) {
    if (o.view.owner[t] !== o.player) continue
    const x = t % o.width, y = Math.floor(t / o.width)
    if (neighbours({ width: o.width, height: o.height }, t).some(n => o.view.owner[n] !== o.player)) edge.push({ x, y })
  }
  // Step a few tiles back from the edge so the tower's own footprint stays inside the border.
  return edge.sort((a, b) => distance(a, target) - distance(b, target) || a.y - b.y || a.x - b.x).slice(0, 4).map(p => ({ x: Math.round(p.x + (home(o)[0]!.x - p.x) * 0.25), y: Math.round(p.y + (home(o)[0]!.y - p.y) * 0.25) }))
}

const STORED = ['log', 'plank', 'stone', 'coal', 'ironore', 'goldore', 'iron', 'gold', 'hammer', 'shovel', 'axe', 'saw', 'pickaxe', 'scythe', 'fishingrod', 'sword']
/** Resources a want depends on, so the AI can expand toward them when none lie inside its border. */
const NEEDS: Record<string, (o: Observation) => (t: number) => boolean> = {
  winery: o => {
    const workflow = o.rules.buildings.find(b => b.id === 'winery')?.workflow
    return t => {
      if (workflow?.kind !== 'cultivate' || !workflow.slope || o.object(t)) return false
      const height = o.elevation(t), around = neighbours(o, t)
      return height !== null && [t, ...around].every(n => workflow.ground?.includes(o.terrain(n) ?? ''))
        && around.some(n => Math.abs((o.elevation(n) ?? height) - height) >= workflow.slope!)
    }
  },
  woodcutter: o => objectPredicate(o, 'tree'), stonecutter: o => objectPredicate(o, 'stone'),
  fisher: o => waterSource(o, 'sea'), waterworks: o => waterSource(o, 'river'),
}

/** A known resource without room for its workplace is expanded toward through ordinary pioneer orders. */
function resourceFrontier(o: Observation, policy: Want[], siteFor: (want: Want) => Point | null = want => placeNear(o, want.building, want.near(o))): Point | null {
  const center = home(o)[0]
  if (!center) return null
  let candidates: Point[] | null = null
  const getCandidates = (): Point[] => {
    if (candidates) return candidates
    const walkable = terrainGroupsOf(o.rules).walkable
    const blocked = new Set(o.rules.objects.filter(object => object.blocks).map(object => object.id))
    const joined = mainland(o), { width, height, explored } = o, size = width * height, ownerLayer = o.view.owner, player = o.player
    const occupied = new Uint8Array(size)
    for (let bi = 0; bi < o.view.buildings.length; bi++) {
      const b = o.view.buildings[bi]!, fp = ruleById(o.rules, b.type)!.footprint
      for (let fi = 0; fi < fp.length; fi++) {
        const px = b.x + fp[fi]![0], py = b.y + fp[fi]![1]
        if (px >= 0 && py >= 0 && px < width && py < height) occupied[py * width + px] = 1
      }
    }
    candidates = []
    for (let tile = 0; tile < size; tile++) {
      if (ownerLayer[tile] !== 0 || !explored(tile) || occupied[tile] || !joined.has(tile)) continue
      if (!walkable.has(o.terrain(tile) ?? '') || blocked.has(o.object(tile) ?? '')) continue
      if (hasMatchingNeighbour(width, height, tile, next => ownerLayer[next] === player)) {
        const x = tile % width
        candidates.push({ x, y: (tile - x) / width })
      }
    }
    return candidates
  }
  for (const want of policy) {
    if (own(o, want.building) >= want.count || (want.when && !want.when(o, type => own(o, type)))) continue
    const workflow = o.rules.buildings.find(rule => rule.id === want.building)?.workflow
    const mineral = workflow?.kind === 'extract' && workflow.food ? workflow.resource : null
    const visible = NEEDS[want.building]
    if ((!mineral && !visible) || siteFor(want)) continue
    const known = mineral ? o.view.signs.filter(sign => sign.good === mineral && sign.amount > 0 && [0, o.player].includes(o.view.owner[sign.tile]!))
      .map(sign => ({ x: sign.tile % o.width, y: Math.floor(sign.tile / o.width) }))
      .sort((a, b) => distance(a, center) - distance(b, center) || a.y - b.y || a.x - b.x)
      : find(o, visible!(o), o.width * o.height, { neutral: true })
    for (const target of known) {
      const list = getCandidates()
      if (!list.length) continue
      let best = list[0]!, bestDist = distance(best, target)
      for (let i = 1; i < list.length; i++) {
        const c = list[i]!, d = distance(c, target)
        if (d < bestDist || (d === bestDist && (c.y < best.y || (c.y === best.y && c.x < best.x)))) {
          best = c; bestDist = d
        }
      }
      return best
    }
  }
  return null
}

/** Residences a computer player builds at most to free carriers for a colony party. An engineering choice. */
const MAX_RESIDENCES = 8
/**
 * A further small residence at home, for a player whose every carrier is held by the carrier quota: no specialist
 * can then be equipped, however many tools lie ready. Null while one is being built, at the cap, or without a site
 * or the materials.
 */
export function residenceForCarriers(o: Observation): Order | null {
  const rule = ruleById(o.rules, 'small-residence')
  if (!rule) return null
  const carriers = o.view.professions.carrier ?? 0
  if ((o.spareCarriers ?? (carriers - Math.ceil(o.view.population * o.settings.carrierRatio / 100))) >= 1) return null
  let homeCount = 0
  for (let i = 0; i < o.view.buildings.length; i++) {
    const b = o.view.buildings[i]!
    if (b.owner !== o.player || !rule.residents || !ruleById(o.rules, b.type)?.residents) continue
    if (b.phase !== 'active') return null
    homeCount++
  }
  if (homeCount >= MAX_RESIDENCES) return null
  for (const good in rule.cost) if (free(o, good) < rule.cost[good]!) return null
  const at = placeNear(o, 'small-residence', holdings(o))
  return at ? { type: 'build', building: 'small-residence', ...at } : null
}

let scratchChecked = new Uint32Array(0)
let scratchCheckedGen = 0
let scratchSeen = new Uint32Array(0)
let scratchSeenGen = 0

function anyInArea(width: number, height: number, cx: number, cy: number, radius: number, pred: (tile: number) => boolean): boolean {
  const y0 = Math.max(0, cy - radius), y1 = Math.min(height - 1, cy + radius)
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy
    const xMin = Math.max(0, cx + (dy >= 0 ? dy - radius : -radius))
    const xMax = Math.min(width - 1, cx + (dy >= 0 ? radius : radius + dy))
    const row = y * width
    for (let x = xMin; x <= xMax; x++) {
      if (pred(row + x)) return true
    }
  }
  return false
}

let scratchMainlandOpen = new Int32Array(0)
let scratchMainlandTiles = new Int32Array(0)

const mainlands = new WeakMap<object, ReadonlySet<number>>()
/**
 * The known land joined to the player's castle. Ground of the player's own across water is not part of it: nobody
 * can walk there to build, so a site ordered there stood unbuilt for the rest of the game.
 */
export function mainland(o: Observation): ReadonlySet<number> {
  const customExplored = !defaultExploredFns.has(o.explored)
  if (!customExplored) {
    const known = mainlands.get(o.view)
    if (known) return known
  }
  const keep = homeKeep(o)
  if (!keep) { if (!customExplored) mainlands.set(o.view, EMPTY_TILE_SET); return EMPTY_TILE_SET }
  const { width, height, explored } = o, size = width * height
  const start = keep.y * width + keep.x
  if (!customExplored && o.topoCache && o.topoCache.mainland && o.topoCache.keepTile === start) {
    mainlands.set(o.view, o.topoCache.mainland)
    return o.topoCache.mainland
  }
  const groups = terrainGroupsOf(o.rules)
  const walkable = groups.walkable, walkableMask = groups.walkableMask, tc = o.terrainCode
  // Each tile is judged once, whether or not it joins; its neighbours ask up to six times.
  if (scratchSeen.length < size) {
    scratchSeen = new Uint32Array(size)
    scratchSeenGen = 0
    scratchMainlandOpen = new Int32Array(size)
    scratchMainlandTiles = new Int32Array(size)
  }
  if (++scratchSeenGen === 0xFFFFFFFF) { scratchSeen.fill(0); scratchSeenGen = 1 }
  const seen = scratchSeen, seenGen = scratchSeenGen, open = scratchMainlandOpen, tiles = scratchMainlandTiles
  const mask = new Uint8Array(size)
  let openLen = 0, count = 0
  mask[start] = 1; tiles[count++] = start; seen[start] = seenGen; open[openLen++] = start
  if (tc && !customExplored) {
    const expLayer = o.view.explored
    const wMinus1 = width - 1, hMinus1 = height - 1
    const dOff0 = DIR_DX[0] + DIR_DY[0] * width, dOff1 = DIR_DX[1] + DIR_DY[1] * width, dOff2 = DIR_DX[2] + DIR_DY[2] * width
    const dOff3 = DIR_DX[3] + DIR_DY[3] * width, dOff4 = DIR_DX[4] + DIR_DY[4] * width, dOff5 = DIR_DX[5] + DIR_DY[5] * width
    while (openLen > 0) {
      const cur = open[--openLen]!
      const y = (cur / width) | 0, x = cur - y * width
      if (x > 0 && x < wMinus1 && y > 0 && y < hMinus1) {
        for (let d = 0; d < 6; d++) {
          const next = cur + (d === 0 ? dOff0 : d === 1 ? dOff1 : d === 2 ? dOff2 : d === 3 ? dOff3 : d === 4 ? dOff4 : dOff5)
          if (seen[next] === seenGen) continue
          seen[next] = seenGen
          if (expLayer[next] === 1 && walkableMask[tc(next)] === 1) {
            mask[next] = 1; tiles[count++] = next; open[openLen++] = next
          }
        }
      }
      else {
        for (let d = 0; d < 6; d++) {
          const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const next = ny * width + nx
          if (seen[next] === seenGen) continue
          seen[next] = seenGen
          if (expLayer[next] === 1 && walkableMask[tc(next)] === 1) {
            mask[next] = 1; tiles[count++] = next; open[openLen++] = next
          }
        }
      }
    }
  }
  else {
    while (openLen > 0) {
      const cur = open[--openLen]!
      const x = cur % width, y = (cur - x) / width
      for (let d = 0; d < 6; d++) {
        const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (seen[next] === seenGen) continue
        seen[next] = seenGen
        if (explored(next) && walkable.has(o.terrain(next) ?? '')) {
          mask[next] = 1; tiles[count++] = next; open[openLen++] = next
        }
      }
    }
  }
  const joined = new TileBitSet(mask, tiles.slice(0, count), count)
  if (!customExplored) {
    mainlands.set(o.view, joined)
    if (o.topoCache) { o.topoCache.keepTile = start; o.topoCache.mainland = joined }
  }
  return joined
}

const ownedBoundsCache = new WeakMap<Observation['view'], { minX: number, maxX: number, minY: number, maxY: number }>()
function ownedBoundsOf(o: Observation): { minX: number, maxX: number, minY: number, maxY: number } {
  let bounds = ownedBoundsCache.get(o.view)
  if (!bounds) {
    const { width, height, player } = o, ownerLayer = o.view.owner, size = width * height
    const ownerWords = wordsOf(ownerLayer)
    let minX = width, maxX = -1, minY = height, maxY = -1
    for (let tile = 0; tile < size; tile++) {
      if (ownerWords && (tile & 3) === 0) {
        while (tile + 8 <= size && (ownerWords[tile >> 2]! | ownerWords[(tile >> 2) + 1]!) === 0) tile += 8
        while (tile + 4 <= size && ownerWords[tile >> 2] === 0) tile += 4
        if (tile >= size) break
      }
      if (ownerLayer[tile] !== player) continue
      const y = (tile / width) | 0, x = tile - y * width
      if (x < minX) minX = x
      if (x > maxX) maxX = x
      if (y < minY) minY = y
      if (y > maxY) maxY = y
    }
    bounds = { minX, maxX, minY, maxY }
    ownedBoundsCache.set(o.view, bounds)
  }
  return bounds
}

function placeNear(o: Observation, type: string, anchors: Point[]): Point | null {
  if (!anchors.length) return null
  const building = ruleById(o.rules, type)
  if (building?.civilizations && o.civilization && !building.civilizations.includes(o.civilization)) return null
  const joined = mainland(o)
  const { width, height } = o, ownerLayer = o.view.owner, player = o.player, size = width * height
  // Nearby resource anchors share most candidate tiles. Keep their first
  // occurrence so the same pure placement check runs once per search.
  if (scratchChecked.length < size) { scratchChecked = new Uint32Array(size); scratchCheckedGen = 0 }
  if (++scratchCheckedGen === 0xFFFFFFFF) { scratchChecked.fill(0); scratchCheckedGen = 1 }
  const checked = scratchChecked, checkedGen = scratchCheckedGen
  // Harvesting and extracting buildings must have their resource within their working radius.
  const workflow = building?.workflow
  const mine = workflow?.kind === 'extract' && !!workflow.food
  const forecast = mine ? surveyedMineForecast(o.view, o.rules, type) : null
  const need = mine ? null : NEEDS[type]?.(o)
  const radius = workflow && 'radius' in workflow ? workflow.radius : 0
  const workingReach = workflow?.kind === 'extract' && !workflow.food ? radius * 3 : radius
  const shiftedResources = need && workflow?.kind === 'extract'
    ? find(o, waterSource(o, workflow.resource === 'water' ? 'river' : 'sea', true), size, { neutral: true }) : null
  if (shiftedResources && !shiftedResources.length) return null
  let curAnchorX = -1, curAnchorY = -1, curAnchorMatchesNeed = false
  const serves = (x: number, y: number): boolean => {
    if (need && radius) {
      if (shiftedResources) {
        let near = false
        for (let si = 0; si < shiftedResources.length; si++) {
          const p = shiftedResources[si]!
          const dx = x - p.x, dy = y - p.y
          const d = dx * dy >= 0 ? Math.max(dx < 0 ? -dx : dx, dy < 0 ? -dy : dy) : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
          if (d <= workingReach) { near = true; break }
        }
        if (!near) return false
      }
      else {
        let satisfied = false
        if (curAnchorMatchesNeed) {
          const dx = x - curAnchorX, dy = y - curAnchorY
          const d = (dx >= 0) === (dy >= 0)
            ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
            : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
          if (d <= radius) satisfied = true
        }
        if (!satisfied && !anyInArea(width, height, x, y, radius, need)) return false
      }
    }
    return workflow?.kind !== 'harvest' || o.harvestable(type, x, y)
  }
  const tc = o.terrainCode
  const groundMask = tc ? (terrainGroupsOf(o.rules).groundMasks.get(type) ?? null) : null
  const expLayer = o.view.explored
  const tryTile = (x: number, y: number): boolean => {
    if (x < 0 || y < 0 || x >= width || y >= height) return false
    const tile = y * width + x
    if (checked[tile] === checkedGen || expLayer[tile] !== 1) return false
    checked[tile] = checkedGen
    if (ownerLayer[tile] !== player || !joined.has(tile)) return false
    // Ground requirements are a necessary public precondition. Mines
    // need not ask the full footprint validator about every grass tile.
    if (groundMask) {
      const code = tc!(tile)
      if (code < 0 || groundMask[code] !== 1) return false
    }
    else if (building?.ground && !building.ground.includes(o.terrain(tile) ?? '')) return false
    if (forecast && !forecast({ x, y })) return false
    return !o.placement(type, x, y) && serves(x, y)
  }
  const bounds = ownedBoundsOf(o)
  if (bounds.maxX >= bounds.minX) {
    const bMinX = bounds.minX - 14, bMaxX = bounds.maxX + 14, bMinY = bounds.minY - 14, bMaxY = bounds.maxY + 14
    for (let a = 0; a < anchors.length; a++) {
      const anchor = anchors[a]!, ax = anchor.x, ay = anchor.y
      if (ax < bMinX || ax > bMaxX || ay < bMinY || ay > bMaxY) continue
      curAnchorX = ax; curAnchorY = ay
      curAnchorMatchesNeed = !!(need && radius && !shiftedResources && ax >= 0 && ay >= 0 && ax < width && ay < height && need(ay * width + ax))
      if (tryTile(ax, ay)) return { x: ax, y: ay }
      for (let r = 1; r <= 14; r++) {
        // Visit the exact square perimeter in row-major order (dy ascending, dx ascending).
        const topY = ay - r
        if (topY >= 0 && topY < height) {
          const x0 = Math.max(0, ax - r), x1 = Math.min(width - 1, ax + r)
          for (let x = x0; x <= x1; x++) if (tryTile(x, topY)) return { x, y: topY }
        }
        const midY0 = Math.max(0, ay - r + 1), midY1 = Math.min(height - 1, ay + r - 1)
        const leftX = ax - r, rightX = ax + r
        const hasLeft = leftX >= 0 && leftX < width, hasRight = rightX >= 0 && rightX < width
        if (hasLeft || hasRight) {
          for (let y = midY0; y <= midY1; y++) {
            if (hasLeft && tryTile(leftX, y)) return { x: leftX, y }
            if (hasRight && tryTile(rightX, y)) return { x: rightX, y }
          }
        }
        const botY = ay + r
        if (botY >= 0 && botY < height) {
          const x0 = Math.max(0, ax - r), x1 = Math.min(width - 1, ax + r)
          for (let x = x0; x <= x1; x++) if (tryTile(x, botY)) return { x, y: botY }
        }
      }
    }
  }
  // Every tile outside radius 14 of all own+neutral harvest targets has hexDist >= chebDist >= 15 > radius,
  // so harvestableSite is mathematically guaranteed false on all remaining distant tiles.
  if (workflow?.kind === 'harvest' && radius > 0 && radius <= 14 && allResourceAnchors.has(anchors)) return null
  curAnchorMatchesNeed = false
  // Once the nearby city fills, known owned ground can still have room.
  // Enumerate it once instead of extending the nested ring loops across the
  // whole map. Nearby choices above keep their established preference.
  const distant: (Point & { rank: number })[] = []
  const ownerWords = wordsOf(ownerLayer)
  for (let tile = 0; tile < size; tile++) {
    if (ownerWords && (tile & 3) === 0) {
      while (tile + 8 <= size && (ownerWords[tile >> 2]! | ownerWords[(tile >> 2) + 1]!) === 0) tile += 8
      while (tile + 4 <= size && ownerWords[tile >> 2] === 0) tile += 4
      if (tile >= size) break
    }
    if (ownerLayer[tile] !== player || checked[tile] === checkedGen || expLayer[tile] !== 1 || !joined.has(tile)) continue
    if (groundMask) {
      const code = tc!(tile)
      if (code < 0 || groundMask[code] !== 1) continue
    }
    else if (building?.ground && !building.ground.includes(o.terrain(tile) ?? '')) continue
    const y = (tile / width) | 0, x = tile - y * width
    let rank = Infinity
    for (let a = 0; a < anchors.length; a++) {
      const anc = anchors[a]!
      const dx = x - anc.x, dy = y - anc.y
      const cheb = (dx < 0 ? -dx : dx) > (dy < 0 ? -dy : dy) ? (dx < 0 ? -dx : dx) : (dy < 0 ? -dy : dy)
      if (cheb < rank) rank = cheb
    }
    distant.push({ x, y, rank })
  }
  distant.sort((a, b) => a.rank - b.rank || a.y - b.y || a.x - b.x)
  for (let i = 0; i < distant.length; i++) {
    const { x, y } = distant[i]!
    if (!o.placement(type, x, y) && serves(x, y)) return { x, y }
  }
  return null
}

/** Runs a computer player's decisions on its cadence by enqueuing ordinary commands for the current tick. */
export function stepAI(session: Session, ai: EconomicAI, sequence: { next: number }): void {
  if (session.state.tick % ai.interval !== 0) return
  for (const order of ai.decide(observe(session, ai.player))) {
    const rejected = session.enqueue({ ...order, tick: session.state.tick, player: ai.player, seq: sequence.next++ })
    if (rejected) ai.results.push(rejected)
  }
}
