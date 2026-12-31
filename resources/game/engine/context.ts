import type { Point } from './geometry'
import type { BuildingRule, Goods, ObjectRule, ProfessionRule, RulesProfile, TerrainRule } from './rules'
import type { ChunkDigest } from './digest'
import type { Building, GameEvent, Ledger, Settler, Stack, State } from './state'
import { createDigest, touch } from './digest'
import { indexOf, pointOf } from './geometry'
import { add, emptyLedger } from './state'

/** Derived lookups rebuilt from State. protectedAt and doorAt count overlapping reservations. */
export interface Index {
  buildingAt: Int32Array
  protectedAt: Int32Array
  settlerAt: Int32Array
  groundStackAt: Int32Array
  doorAt: Uint8Array
  buildingStacks: Map<number, Stack[]>
  /** Settlers currently not holding a tile and not inside a building (active walkers). */
  unheldSettlers: Set<Settler>
}
export interface Context {
  rules: RulesProfile, state: State, index: Index
  /** Map and fog chunks written since the session last took its checksum. */
  digest: ChunkDigest
  /** Derived from walkability and current borders, never persisted in a checkpoint. */
  landPaths?: {
    navigation: number
    players: Map<number, Map<number, boolean>>
    failedMoves: Map<string | number, { ok: false, reason: 'unreachable' | 'search-limit' | 'invalid', expanded: number }>
    reachable?: Map<number, ReadonlySet<number>>
    components?: Map<number, { ids: Int32Array, sets: (ReadonlySet<number> | undefined)[], nextId: number }>
  }
  /** Derived special-building lists keyed by (navigation, buildings.size); never persisted. */
  specialBuildingsCache?: {
    navigation: number
    count: number
    healers: Building[]
    temples: Building[]
    donkeyFarms: Building[]
    siegeHalls: Building[]
    shipyards: Building[]
  }
  /** Monotonic per-player exploration revision counter (incremented when explored flips 0 -> 1); derived, never persisted. */
  exploredVersion?: Uint32Array
  /** Derived AI topology caches keyed by player id and invalidated on navigation or exploration changes; never persisted. */
  aiTopo?: Map<number, {
    nav: number
    expVer: number
    keepTile: number
    mainland?: ReadonlySet<number>
    sea?: ReadonlySet<number>
  }>
  building: Map<string, BuildingRule>, profession: Map<string, ProfessionRule>
  buildingRecord: Record<string, BuildingRule>, professionRecord: Record<string, ProfessionRule>
  terrain: TerrainRule[], objects: ObjectRule[], objectIndex: Map<string, number>, goodIndex: Map<string, number>
  /** Precomputed per-terrain step cost (0 = unwalkable, >0 = ticksPerStep * moveCost). */
  terrainStepCost: Float64Array
  /** Precomputed per-object blocking flag indexed by map.object[tile] (0 = none/passable, 1 = blocks). */
  objectBlocks: Uint8Array
}

interface RuleLookups {
  building: Map<string, BuildingRule>
  profession: Map<string, ProfessionRule>
  buildingRecord: Record<string, BuildingRule>
  professionRecord: Record<string, ProfessionRule>
  objectIndex: Map<string, number>
  goodIndex: Map<string, number>
  terrainStepCost: Float64Array
  objectBlocks: Uint8Array
}
const RULE_LOOKUPS = new WeakMap<RulesProfile, RuleLookups>()
function lookupsFor(rules: RulesProfile): RuleLookups {
  let cached = RULE_LOOKUPS.get(rules)
  if (!cached) {
    const building = new Map<string, BuildingRule>()
    const buildingRecord: Record<string, BuildingRule> = Object.create(null)
    for (let i = 0; i < rules.buildings.length; i++) { const b = rules.buildings[i]!; building.set(b.id, b); buildingRecord[b.id] = b }
    const profession = new Map<string, ProfessionRule>()
    const professionRecord: Record<string, ProfessionRule> = Object.create(null)
    for (let i = 0; i < rules.professions.length; i++) { const p = rules.professions[i]!; profession.set(p.id, p); professionRecord[p.id] = p }
    const objectIndex = new Map<string, number>()
    const objectBlocks = new Uint8Array(rules.objects.length + 1)
    for (let i = 0; i < rules.objects.length; i++) {
      objectIndex.set(rules.objects[i]!.id, i + 1)
      objectBlocks[i + 1] = rules.objects[i]!.blocks ? 1 : 0
    }
    const goodIndex = new Map<string, number>()
    for (let i = 0; i < rules.goods.length; i++) goodIndex.set(rules.goods[i]!, i + 1)
    const ticksPerStep = rules.movement.ticksPerStep
    const terrainStepCost = new Float64Array(rules.terrain.length)
    for (let i = 0; i < rules.terrain.length; i++) {
      const t = rules.terrain[i]!
      terrainStepCost[i] = t.walkable ? ticksPerStep * t.moveCost : 0
    }
    cached = { building, profession, buildingRecord, professionRecord, objectIndex, goodIndex, terrainStepCost, objectBlocks }
    RULE_LOOKUPS.set(rules, cached)
  }
  return cached
}

export function createContext(rules: RulesProfile, state: State): Context {
  const size = state.map.width * state.map.height
  const lookups = lookupsFor(rules)
  const ctx: Context = {
    rules, state, digest: createDigest(state.map.width, state.map.height),
    index: { buildingAt: new Int32Array(size), protectedAt: new Int32Array(size), settlerAt: new Int32Array(size), groundStackAt: new Int32Array(size), doorAt: new Uint8Array(size), buildingStacks: new Map(), unheldSettlers: new Set() },
    building: lookups.building, profession: lookups.profession,
    buildingRecord: lookups.buildingRecord, professionRecord: lookups.professionRecord,
    terrain: rules.terrain, objects: rules.objects, objectIndex: lookups.objectIndex, goodIndex: lookups.goodIndex,
    terrainStepCost: lookups.terrainStepCost, objectBlocks: lookups.objectBlocks,
  }
  for (const b of state.buildings.values()) markFootprint(ctx, b, b.id)
  for (const s of state.settlers.values()) {
    if (s.holding) ctx.index.settlerAt[tileOf(ctx, s)] = s.id
    else ctx.index.unheldSettlers.add(s)
  }
  for (const s of state.stacks.values()) {
    if (s.role === 'ground') ctx.index.groundStackAt[s.tile] = s.id
    if (s.building) {
      let list = ctx.index.buildingStacks.get(s.building)
      if (!list) { list = []; ctx.index.buildingStacks.set(s.building, list) }
      list.push(s)
    }
  }
  return ctx
}

export const tileOf = (ctx: Context, p: Point): number => indexOf(ctx.state.map, p.x, p.y)
export const pointAt = (ctx: Context, tile: number): Point => pointOf(ctx.state.map, tile)
export const ruleOf = (ctx: Context, b: Building): BuildingRule => ctx.buildingRecord[b.type]!
export const terrainAt = (ctx: Context, tile: number): TerrainRule => ctx.terrain[ctx.state.map.terrain[tile]!]!

/** Cached special-role building buckets refreshed only when buildings are added, removed, or navigation changes. */
export function specialBuildings(ctx: Context): NonNullable<Context['specialBuildingsCache']> {
  const nav = ctx.state.navigation
  const count = ctx.state.buildings.size
  let cache = ctx.specialBuildingsCache
  if (cache && cache.navigation === nav && cache.count === count) return cache
  if (!cache) {
    cache = { navigation: nav, count, healers: [], temples: [], donkeyFarms: [], siegeHalls: [], shipyards: [] }
    ctx.specialBuildingsCache = cache
  }
  else {
    cache.navigation = nav
    cache.count = count
    cache.healers.length = 0
    cache.temples.length = 0
    cache.donkeyFarms.length = 0
    cache.siegeHalls.length = 0
    cache.shipyards.length = 0
  }
  for (const b of ctx.state.buildings.values()) {
    const r = ctx.buildingRecord[b.type]
    if (!r) continue
    if (r.heal) cache.healers.push(b)
    if (r.temple) cache.temples.push(b)
    if (r.donkeyBreed) cache.donkeyFarms.push(b)
    if (r.siege) cache.siegeHalls.push(b)
    if (r.shipyard) cache.shipyards.push(b)
  }
  return cache
}
export const objectAt = (ctx: Context, tile: number): ObjectRule | null => { const i = ctx.state.map.object[tile]!; return i ? ctx.objects[i - 1]! : null }
export const footprint = (rule: BuildingRule, at: Point): Point[] => rule.footprint.map(([dx, dy]) => ({ x: at.x + dx, y: at.y + dy }))
export const doorOf = (ctx: Context, b: Building): number => { const rule = ruleOf(ctx, b); return indexOf(ctx.state.map, b.x + rule.door[0], b.y + rule.door[1]) }

export function markFootprint(ctx: Context, b: Building, value: number): void {
  const rule = ruleOf(ctx, b), map = ctx.state.map, { width, height } = map
  const delta = value === 0 ? -1 : 1
  for (let i = 0; i < rule.footprint.length; i++) {
    const off = rule.footprint[i]!
    ctx.index.buildingAt[(b.y + off[1]) * width + b.x + off[0]] = value
  }
  for (let i = 0; i < rule.protected.length; i++) {
    const off = rule.protected[i]!
    const x = b.x + off[0], y = b.y + off[1]
    // Two buildings can reserve the same verge. Clearing one must leave
    // the other protected just as it would be after rebuilding the index.
    if (x >= 0 && y >= 0 && x < width && y < height) {
      const tile = y * width + x
      ctx.index.protectedAt[tile] = ctx.index.protectedAt[tile]! + delta
    }
  }
  const dx = b.x + rule.door[0], dy = b.y + rule.door[1]
  if (dx >= 0 && dy >= 0 && dx < width && dy < height) {
    const tile = dy * width + dx
    ctx.index.protectedAt[tile] = ctx.index.protectedAt[tile]! + delta
    ctx.index.doorAt[tile] = ctx.index.doorAt[tile]! + delta
  }
}
/** Tile of a building-relative offset, or the door when the offset lies outside the map. */
export function offsetTile(ctx: Context, b: Building, at: readonly [number, number]): number {
  const x = b.x + at[0], y = b.y + at[1], map = ctx.state.map
  return x >= 0 && y >= 0 && x < map.width && y < map.height ? y * map.width + x : doorOf(ctx, b)
}
export function occupy(ctx: Context, s: Settler, tile: number): void { if (ctx.index.settlerAt[tile] === 0) { ctx.index.settlerAt[tile] = s.id; s.holding = true; ctx.index.unheldSettlers.delete(s) } }
export function vacate(ctx: Context, s: Settler, tile: number): void { if (ctx.index.settlerAt[tile] === s.id) { ctx.index.settlerAt[tile] = 0; s.holding = false; ctx.index.unheldSettlers.add(s) } }

/** Static traversability: terrain, blocking objects and building footprints. Doors stay open. */
export function passable(ctx: Context, tile: number): boolean {
  if (ctx.index.buildingAt[tile] !== 0) return false
  const map = ctx.state.map
  return ctx.terrainStepCost[map.terrain[tile]!]! > 0 && ctx.objectBlocks[map.object[tile]!] === 0
}

export function nextId(ctx: Context): number { return ctx.state.nextId++ }
/** Records that a map or fog tile changed, so the incremental checksum rehashes its chunk. */
export function changed(ctx: Context, tile: number): void { touch(ctx.digest, ctx.state.map.width, tile) }
export function ledger(ctx: Context, player: number): Ledger { return ctx.state.ledger[player] ??= emptyLedger() }
export function record(ctx: Context, player: number, kind: 'created' | 'produced' | 'recovered' | 'consumed' | 'destroyed' | 'equipped', good: string, amount: number): void { add(ledger(ctx, player)[kind], good, amount) }

/** Move existing goods between accounts. Account 0 holds unclaimed map piles. */
export function transferGoods(ctx: Context, from: number, to: number, good: string, amount: number): void {
  if (from === to || amount <= 0) return
  add(ledger(ctx, from).lost ??= {}, good, amount)
  add(ledger(ctx, to).gained ??= {}, good, amount)
}

export function emit(ctx: Context, event: Omit<GameEvent, 'tick'>): void {
  ctx.state.events.push({ tick: ctx.state.tick, ...event })
  if (ctx.state.events.length > 256) ctx.state.events.splice(0, ctx.state.events.length - 256)
}

export function createStack(ctx: Context, stack: Omit<Stack, 'id' | 'reservedIn' | 'reservedOut'>): Stack {
  const created: Stack = { id: nextId(ctx), reservedIn: 0, reservedOut: 0, ...stack }
  ctx.state.stacks.set(created.id, created)
  if (created.role === 'ground') ctx.index.groundStackAt[created.tile] = created.id
  if (created.building) {
    let list = ctx.index.buildingStacks.get(created.building)
    if (!list) { list = []; ctx.index.buildingStacks.set(created.building, list) }
    list.push(created)
  }
  return created
}
export function deleteStack(ctx: Context, s: Stack): void {
  if (!ctx.state.stacks.delete(s.id)) return
  if (s.role === 'ground' && ctx.index.groundStackAt[s.tile] === s.id) ctx.index.groundStackAt[s.tile] = 0
  if (s.building) {
    const list = ctx.index.buildingStacks.get(s.building)
    if (list) {
      const idx = list.indexOf(s)
      if (idx >= 0) {
        list.splice(idx, 1)
        if (list.length === 0) ctx.index.buildingStacks.delete(s.building)
      }
    }
  }
}
export const available = (s: Stack): number => s.amount - s.reservedOut
export const room = (s: Stack): number => s.capacity - s.amount - s.reservedIn

/** Removes empty, unreserved stacks that do not represent a fixed building slot. */
export function prune(ctx: Context, s: Stack): void {
  if (s.amount === 0 && s.reservedIn === 0 && s.reservedOut === 0 && (s.role === 'ground' || s.role === 'storage' || s.role === 'construction')) {
    deleteStack(ctx, s)
  }
}

export function stacksOf(ctx: Context, building: number): Stack[] { return [...(ctx.index.buildingStacks.get(building) ?? [])] }
export function totals(goods: Goods[]): Goods {
  const result: Goods = {}
  for (let i = 0; i < goods.length; i++) {
    const g = goods[i]!
    for (const k in g) add(result, k, g[k]!)
  }
  return result
}
