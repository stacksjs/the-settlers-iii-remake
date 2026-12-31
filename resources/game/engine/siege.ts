import type { Context } from './context'
import type { Direction, Point } from './geometry'
import type { SiegeRule } from './rules'
import type { Building, SiegeEngine } from './state'
import { changed, doorOf, emit, footprint, markFootprint, nextId, pointAt, prune, record, ruleOf, specialBuildings, tileOf } from './context'
import { area, directionBetween, distance, inside } from './geometry'
import { terrainIs } from './landscapes'
import { hostile, inPeacetime } from './diplomacy'
import { cancelJobsFor, moveStackGoodsToGround, slot } from './logistics'
import { endTreatment, redraw } from './military'
import { templeLost } from './religion'
import { release } from './workforce'

const NO_ORDER = -1
const DEFAULT_ROUTE_LIMIT = 12_000
const DIR_DX = [0, 1, 1, 0, -1, -1] as const
const DIR_DY = [-1, 0, 1, 1, 0, -1] as const

// Generation-stamped scratch buffers for siege A*.
let siegeBufSize = 0
let siegeGen = 0
let siegeGStamp = new Uint32Array(0)
let siegeClosedStamp = new Uint32Array(0)
let siegeGScore = new Int32Array(0)
let siegeCame = new Int32Array(0)
let siegeHeapCap = 0
let siegeHeapF = new Int32Array(0)
let siegeHeapTile = new Int32Array(0)
const orderedSiegeScratch: SiegeEngine[] = []
const freeSiegeSeenScratch = new Set<number>()
const freeSiegeQueueScratch: number[] = []
const freeSiegeOccupiedScratch = new Set<number>()

function ensureSiegeBuf(size: number): number {
  if (siegeBufSize < size) {
    siegeBufSize = size
    siegeGStamp = new Uint32Array(size)
    siegeClosedStamp = new Uint32Array(size)
    siegeGScore = new Int32Array(size)
    siegeCame = new Int32Array(size)
    siegeGen = 0
  }
  siegeGen++
  if (siegeGen === 0xFFFFFFFF) {
    siegeGStamp.fill(0)
    siegeClosedStamp.fill(0)
    siegeGen = 1
  }
  return siegeGen
}

function ensureSiegeHeap(needed: number): void {
  if (siegeHeapCap >= needed) return
  const nextCap = Math.max(256, siegeHeapCap * 2, needed)
  const nextF = new Int32Array(nextCap)
  const nextT = new Int32Array(nextCap)
  if (siegeHeapCap > 0) {
    nextF.set(siegeHeapF)
    nextT.set(siegeHeapTile)
  }
  siegeHeapF = nextF
  siegeHeapTile = nextT
  siegeHeapCap = nextCap
}

function hexDist(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  return (dx >= 0) === (dy >= 0)
    ? ((dx < 0 ? -dx : dx) > (dy < 0 ? -dy : dy) ? (dx < 0 ? -dx : dx) : (dy < 0 ? -dy : dy))
    : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
}

/** Structural health of a building before siege damage. */
export function maxBuildingHealth(ctx: Context, b: Building): number {
  return structuralHealth(ruleOf(ctx, b))
}

export function structuralHealth(rule: { id: string, military?: boolean }): number {
  if (rule.id === 'castle') return 200
  if (rule.id === 'large-tower') return 140
  if (rule.military) return 100
  return 80
}

const SIEGE_RULES_CACHE = new WeakMap<Context['rules'], Map<SiegeEngine['kind'], SiegeRule>>()

/** Siege rule matching a siege engine kind in the current rules profile. */
export function siegeRuleFor(ctx: Context, kind: SiegeEngine['kind']): SiegeRule | undefined {
  let byKind = SIEGE_RULES_CACHE.get(ctx.rules)
  if (!byKind) {
    byKind = new Map()
    for (let i = 0; i < ctx.rules.buildings.length; i++) {
      const s = ctx.rules.buildings[i]!.siege
      if (s && !byKind.has(s.kind)) byKind.set(s.kind, s)
    }
    SIEGE_RULES_CACHE.set(ctx.rules, byKind)
  }
  return byKind.get(kind)
}

/**
 * Manual (Instruments of War): siege engines are large and cannot cross
 * forests, stone fields, mountains, swamps, or water.
 */
export function siegePassable(ctx: Context, tile: number): boolean {
  const map = ctx.state.map
  if (ctx.index.buildingAt[tile] !== 0 || map.object[tile] !== 0) return false
  const t = ctx.terrain[map.terrain[tile]!]!
  if (!t.walkable || t.water || terrainIs(t, 'mountain') || t.id === 'swamp' || t.id === 'moor') return false
  // Refuse narrow gaps inside forests or boulder fields (2+ adjacent blocking map objects).
  const { width, height, object: objectLayer } = map
  const objects = ctx.objects
  const x = tile % width, y = (tile - x) / width
  let blockingAround = 0
  for (let d = 0; d < 6; d++) {
    const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
    const obj = objectLayer[ny * width + nx]!
    if (obj !== 0 && objects[obj - 1]!.blocks) {
      if (++blockingAround >= 2) return false
    }
  }
  return true
}

function siegeStepCost(ctx: Context, from: number, to: number): number {
  if (!siegePassable(ctx, to)) return Infinity
  const climb = Math.abs(ctx.state.map.elevation[to]! - ctx.state.map.elevation[from]!)
  if (climb > ctx.rules.movement.maxClimb) return Infinity
  return 1 + climb
}

/** Bounded A* pathfinder for wheeled siege engines on open ground. */
export function siegeRoute(ctx: Context, from: number, goal: number, stopWithin = 0, limit = DEFAULT_ROUTE_LIMIT): number[] | null {
  const width = ctx.state.map.width
  const gx = goal % width, gy = (goal - gx) / width
  const fx = from % width, fy = (from - fx) / width
  if (hexDist(fx, fy, gx, gy) <= stopWithin) return []
  if (stopWithin === 0 && !siegePassable(ctx, goal)) return null
  return findSiegePath(ctx, from, limit, tile => {
    const tx = tile % width
    return hexDist(tx, (tile - tx) / width, gx, gy)
  }, stopWithin)
}

// A distance of zero at every destination and a constant elsewhere gives
// a uniform-cost search for the nearest reachable ammunition pile.
function findSiegePath(ctx: Context, from: number, limit: number, estimate: (tile: number) => number, stopWithin: number): number[] | null {
  const map = ctx.state.map, { width, height, elevation } = map, maxClimb = ctx.rules.movement.maxClimb
  const gen = ensureSiegeBuf(width * height)
  ensureSiegeHeap(256)
  siegeGStamp[from] = gen
  siegeGScore[from] = 0
  let heapLen = 1
  siegeHeapF[0] = estimate(from)
  siegeHeapTile[0] = from
  let expanded = 0
  while (heapLen > 0 && expanded < limit) {
    const cur: number = siegeHeapTile[0]!
    heapLen--
    if (heapLen > 0) {
      const lastF = siegeHeapF[heapLen]!, lastT = siegeHeapTile[heapLen]!
      let i = 0
      for (;;) {
        const l = (i << 1) + 1, r = l + 1
        let s = i, sf = lastF
        if (l < heapLen && siegeHeapF[l]! < sf) { s = l; sf = siegeHeapF[l]! }
        if (r < heapLen && siegeHeapF[r]! < sf) { s = r }
        if (s === i) break
        siegeHeapF[i] = siegeHeapF[s]!
        siegeHeapTile[i] = siegeHeapTile[s]!
        i = s
      }
      siegeHeapF[i] = lastF
      siegeHeapTile[i] = lastT
    }
    if (siegeClosedStamp[cur] === gen) continue
    siegeClosedStamp[cur] = gen
    expanded++
    if (estimate(cur) <= stopWithin) {
      const path: number[] = []
      for (let t = cur; t !== from; t = siegeCame[t]!) path.push(t)
      path.reverse()
      return path
    }
    const baseG = siegeGScore[cur]!, curElev = elevation[cur]!
    const cx = cur % width, cy: number = (cur - cx) / width
    for (let d = 0; d < 6; d++) {
      const nx = cx + DIR_DX[d]!, ny: number = cy + DIR_DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const next = ny * width + nx
      if (siegeClosedStamp[next] === gen) continue
      const diff = elevation[next]! - curElev
      const climb = diff < 0 ? -diff : diff
      if (climb > maxClimb || !siegePassable(ctx, next)) continue
      const g = baseG + 1 + climb
      if (siegeGStamp[next] === gen && g >= siegeGScore[next]!) continue
      siegeGStamp[next] = gen
      siegeGScore[next] = g
      siegeCame[next] = cur
      const f = g + estimate(next)
      if (heapLen >= siegeHeapCap) ensureSiegeHeap(heapLen + 1)
      let i = heapLen++
      while (i > 0) {
        const p = (i - 1) >> 1
        if (siegeHeapF[p]! <= f) break
        siegeHeapF[i] = siegeHeapF[p]!
        siegeHeapTile[i] = siegeHeapTile[p]!
        i = p
      }
      siegeHeapF[i] = f
      siegeHeapTile[i] = next
    }
  }
  return null
}

function freeSiegeTileNear(ctx: Context, origin: number): number | null {
  const { width, height } = ctx.state.map
  freeSiegeSeenScratch.clear()
  freeSiegeSeenScratch.add(origin)
  freeSiegeQueueScratch.length = 1
  freeSiegeQueueScratch[0] = origin
  const engines = ctx.state.siege
  const hasOccupied = Boolean(engines?.length)
  if (hasOccupied) {
    freeSiegeOccupiedScratch.clear()
    for (let i = 0; i < engines!.length; i++) freeSiegeOccupiedScratch.add(tileOf(ctx, engines![i]!))
  }
  for (let i = 0; i < freeSiegeQueueScratch.length && i < 400; i++) {
    const at = freeSiegeQueueScratch[i]!
    if (siegePassable(ctx, at) && (!hasOccupied || !freeSiegeOccupiedScratch.has(at))) return at
    const x = at % width, y = (at - x) / width
    for (let d = 0; d < 6; d++) {
      const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const n = ny * width + nx
      if (!freeSiegeSeenScratch.has(n)) { freeSiegeSeenScratch.add(n); freeSiegeQueueScratch.push(n) }
    }
  }
  return null
}

function facing(from: Point, to: Point): Direction {
  let best = 0
  let bestDist = hexDist(from.x + DIR_DX[0]!, from.y + DIR_DY[0]!, to.x, to.y)
  for (let d = 1; d < 6; d++) {
    const dist = hexDist(from.x + DIR_DX[d]!, from.y + DIR_DY[d]!, to.x, to.y)
    if (dist < bestDist) { best = d; bestDist = dist }
  }
  return best as Direction
}

/** Queues construction of a siege engine at an active siege hall. */
export function orderBuildSiege(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const b = ctx.state.buildings.get(value.building as number)
  if (!b || b.owner !== player) return 'That building is not yours.'
  const rule = ruleOf(ctx, b)
  if (!rule.siege) return 'This building cannot build siege engines.'
  if (b.phase !== 'active') return 'Wait until the siege hall is completed.'
  if (value.type === 'cancel-siege') {
    if (!b.siegeQueue) return 'No siege engines are queued.'
    if (b.siegeQueue === 1 && b.cycle) return 'Work on the last engine has already started.'
    if (!--b.siegeQueue) {
      delete b.siegeQueue
      b.shortage = null
    }
    return null
  }
  const count = value.count === undefined ? 1 : value.count
  if (!Number.isInteger(count) || (count as number) < 1 || (count as number) > 20) return 'Queue between 1 and 20 siege engines.'
  const next = (b.siegeQueue ?? 0) + (count as number)
  if (next > 20) return 'Too many siege engines are queued.'
  b.siegeQueue = next
  return null
}

/** Orders siege engines to move to open ground or bombard a visible enemy building. */
export function orderSiege(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const ids = value.siege
  if (!Array.isArray(ids) || !ids.length || ids.length > 50 || new Set(ids).size !== ids.length) return 'Choose up to 50 siege engines.'
  const engines = ids.map(id => ctx.state.siege?.find(e => e.id === id))
  if (!engines.every((e): e is SiegeEngine => !!e && e.owner === player)) return 'Those are not all your siege engines.'
  if (value.type === 'halt-siege') {
    for (const e of engines) halt(e)
    return null
  }
  if (value.type === 'attack-siege') {
    if (inPeacetime(ctx.state)) return 'Peacetime truce is active — siege bombardment is disabled.'
    const b = ctx.state.buildings.get(value.building as number)
    const seen = ctx.state.players[player - 1]!.visible
    // Where relations need consent they also bind siege: only a building of a player at war may be bombarded.
    if (!b || b.owner === player || (ctx.rules.diplomacyConsent === 'mutual' && !hostile(ctx.state, player, b.owner)) || !footprint(ruleOf(ctx, b), b).some(p => seen[tileOf(ctx, p)] === 1)) return 'Choose a visible enemy building.'
    for (const e of engines) {
      e.attack = b.id; e.order = NO_ORDER; e.path = []; delete e.resupply; delete e.outOfAmmoReported
    }
    return null
  }
  const { x, y } = value
  if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(ctx.state.map, x as number, y as number)) return 'Choose a tile on the map.'
  const target = tileOf(ctx, { x: x as number, y: y as number })
  if (!siegePassable(ctx, target)) return 'Siege engines need clear, open ground.'
  for (const e of engines) {
    e.order = target; e.attack = 0; e.path = []; delete e.resupply; delete e.outOfAmmoReported
  }
  return null
}

/** Clears dangling `e.attack` targets whenever a building is demolished, destroyed, or lost with territory (P3). */
export function clearSiegeTargetsForBuilding(ctx: Context, buildingId: number): void {
  const list = ctx.state.siege
  if (!list?.length) return
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!
    if (e.attack === buildingId) {
      e.attack = 0
      e.path = []
    }
  }
}

/** Let the current wheel step finish, then wait at that tile. */
function halt(e: SiegeEngine): void {
  e.order = NO_ORDER
  e.attack = 0
  e.path = []
  delete e.resupply
  delete e.outOfAmmoReported
}

/** Orders a siege engine to load physical ammunition from its player's available stock. */
export function orderResupplySiege(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const e = ctx.state.siege?.find(eng => eng.id === value.siege)
  if (!e || e.owner !== player) return 'Choose one of your siege engines.'
  const rule = siegeRuleFor(ctx, e.kind)
  if (!rule) return 'These rules have no siege engines.'
  if (e.ammo >= rule.maxAmmo) return 'This siege engine already has full ammunition.'
  halt(e)
  e.resupply = true
  return null
}

function destroyBuildingBySiege(ctx: Context, b: Building, attacker: number): void {
  const rule = ruleOf(ctx, b), door = doorOf(ctx, b)
  cancelJobsFor(ctx, b, 'building destroyed by siege')
  for (const s of [...ctx.state.settlers.values()]) {
    if (s.workplace === b.id || s.inside === b.id) release(ctx, s, 'building destroyed by siege')
    if (s.soldier?.garrison === b.id) { s.soldier.garrison = 0; if (s.program?.kind === 'garrison') s.program = null }
    if (s.soldier?.treatment === b.id) endTreatment(s)
  }
  clearSiegeTargetsForBuilding(ctx, b.id)
  moveStackGoodsToGround(ctx, b, null)
  for (const [t, id] of [...ctx.state.claims]) if (ctx.state.settlers.get(id)?.workplace === b.id) ctx.state.claims.delete(t)
  templeLost(ctx, b)
  markFootprint(ctx, b, 0)
  ctx.state.buildings.delete(b.id)
  ctx.state.navigation++
  changed(ctx, door)
  emit(ctx, { player: b.owner, type: 'destroyed', text: `${rule.name} was destroyed by siege fire`, tile: door, entity: b.id })
  emit(ctx, { player: attacker, type: 'siege-destroyed-target', text: `Enemy ${rule.name} was reduced to rubble`, tile: door, entity: b.id })
  if (rule.territory) redraw(ctx, b)
}

function tickSiegeHalls(ctx: Context): void {
  const allHalls = specialBuildings(ctx).siegeHalls
  if (!allHalls.length) return
  let halls: Building[] | null = null
  for (let i = 0; i < allHalls.length; i++) {
    const b = allHalls[i]!
    if (b.phase !== 'active' || b.suspended || !(b.siegeQueue ?? 0)) continue
    if (!halls) halls = [b]
    else halls.push(b)
  }
  if (!halls) return
  if (halls.length > 1) halls.sort((a, c) => a.id - c.id)
  for (const b of halls) {
    const siege = ruleOf(ctx, b).siege!
    if (b.cycle > 0) {
      if (--b.cycle === 0) {
        const spot = freeSiegeTileNear(ctx, doorOf(ctx, b))
        if (spot === null) { b.cycle = 20; b.shortage = 'no-space'; continue }
        const p = pointAt(ctx, spot)
        const eng: SiegeEngine = {
          id: nextId(ctx), owner: b.owner, kind: siege.kind, x: p.x, y: p.y, dir: 3,
          health: siege.health, ammo: 0, cooldown: 0,
          next: -1, path: [], step: 0, stepTicks: 0, order: NO_ORDER, attack: 0,
        }
        ;(ctx.state.siege ??= []).push(eng)
        b.siegeQueue = (b.siegeQueue ?? 1) - 1
        if (b.siegeQueue <= 0) delete b.siegeQueue
        b.shortage = null
        emit(ctx, { player: b.owner, type: 'siege-built', text: `A ${siege.kind} rolled out of the ${ruleOf(ctx, b).name}`, tile: spot, entity: eng.id })
      }
      continue
    }
    const ready = Object.entries(siege.buildInputs).every(([g, n]) => slot(ctx, b, 'input', g, ruleOf(ctx, b).inputs[g]!).amount >= n)
    if (!ready) { b.shortage = 'inputs'; continue }
    for (const [g, n] of Object.entries(siege.buildInputs)) {
      slot(ctx, b, 'input', g, ruleOf(ctx, b).inputs[g]!).amount -= n
      record(ctx, b.owner, 'consumed', g, n)
    }
    b.cycle = siege.buildWork
    b.shortage = null
  }
}

function moveSiege(ctx: Context, e: SiegeEngine, rule: SiegeRule): void {
  if (e.next >= 0) {
    if (++e.step < e.stepTicks) return
    const p = pointAt(ctx, e.next)
    e.x = p.x; e.y = p.y; e.next = -1; e.step = 0; e.stepTicks = 0
  }
  if (!e.path.length) return
  const from = tileOf(ctx, e), next = e.path[0]!
  if (!Number.isFinite(siegeStepCost(ctx, from, next))) { e.path = []; return }
  e.path.shift()
  e.next = next; e.step = 0
  e.stepTicks = rule.stepTicks
  e.dir = directionBetween(pointAt(ctx, from), pointAt(ctx, next)) ?? e.dir
}

function resupplyStep(ctx: Context, e: SiegeEngine, rule: SiegeRule): void {
  if (e.ammo >= rule.maxAmmo) { delete e.resupply; return }
  const stacks = [...ctx.state.stacks.values()]
    .filter(st => st.owner === e.owner && st.good === rule.ammoGood && st.role !== 'input' && st.role !== 'construction' && st.amount - st.reservedOut > 0)
    .sort((a, b) => distance(e, pointAt(ctx, a.tile)) - distance(e, pointAt(ctx, b.tile)) || a.id - b.id)
  const source = stacks[0]
  if (!source) {
    delete e.resupply
    emit(ctx, { player: e.owner, type: 'siege-no-ammo-stock', text: `No ${rule.ammoGood} available to resupply ${e.kind}`, entity: e.id })
    return
  }
  const sourcePoint = pointAt(ctx, source.tile)
  if (distance(e, sourcePoint) <= 2) {
    source.amount -= 1
    record(ctx, e.owner, 'consumed', rule.ammoGood, 1)
    prune(ctx, source)
    e.ammo = Math.min(rule.maxAmmo, e.ammo + rule.ammoPerGood)
    e.path = []
    if (e.ammo >= rule.maxAmmo) delete e.resupply
    return
  }
  if (!e.path.length && e.next < 0) {
    let path: number[] | null
    if (ctx.rules.siegeSupply === 'queued' && stacks.length > 1) {
      const loading = new Set<number>()
      for (const stack of stacks) for (const t of area(ctx.state.map, pointAt(ctx, stack.tile), 2)) loading.add(t)
      path = findSiegePath(ctx, tileOf(ctx, e), rule.routeLimit ?? DEFAULT_ROUTE_LIMIT, t => loading.has(t) ? 0 : 1, 0)
    }
    else path = siegeRoute(ctx, tileOf(ctx, e), source.tile, 2, rule.routeLimit)
    if (!path) {
      delete e.resupply
      emit(ctx, { player: e.owner, type: 'siege-blocked', text: `${e.kind} could not reach ${rule.ammoGood} for resupply`, entity: e.id })
      return
    }
    e.path = path
  }
}

/**
 * Applies authentic 4-faction Settlers III Gold siege secondary effects:
 * - Roman Catapult: crushes wooden gatehouse doors (+20% door breach bonus)
 * - Egyptian Ballista: piercing bolt wounds a garrisoned defender or adjacent soldier
 * - Asian Cannon: explosive splash damages nearby hostile structures and outdoor troops
 * - Amazon War Gong: sonic shockwave inflicts fear + attack stagger on nearby hostile soldiers
 */
export function applyFactionSiegeImpact(
  ctx: Context,
  b: Building,
  owner: number,
  kind: SiegeEngine['kind'],
  damage: number,
): void {
  if (kind === 'catapult') {
    if (b.doorHealth !== undefined && b.doorHealth > 0) {
      b.doorHealth = Math.max(0, b.doorHealth - Math.max(1, Math.round(damage * 1.2)))
      b.doorHitTick = ctx.state.tick
    }
    return
  }
  if (kind === 'ballista') {
    for (const s of ctx.state.settlers.values()) {
      if (!s.soldier || !hostile(ctx.state, owner, s.owner)) continue
      if (s.inside === b.id || (!s.inside && distance(s, b) <= 2)) {
        s.soldier.health = Math.max(1, s.soldier.health - 18)
        break
      }
    }
    return
  }
  if (kind === 'cannon') {
    const splashDmg = Math.max(1, Math.round(damage * 0.4))
    for (const other of ctx.state.buildings.values()) {
      if (other.id === b.id || !hostile(ctx.state, owner, other.owner) || other.phase !== 'active') continue
      if (distance(other, b) <= 4) {
        other.health = Math.max(1, (other.health ?? maxBuildingHealth(ctx, other)) - splashDmg)
      }
    }
    for (const s of ctx.state.settlers.values()) {
      if (!s.soldier || s.inside || !hostile(ctx.state, owner, s.owner)) continue
      if (distance(s, b) <= 3) s.soldier.health = Math.max(1, s.soldier.health - 12)
    }
    return
  }
  if (kind === 'war-gong') {
    const until = ctx.state.tick + 50
    for (const s of ctx.state.settlers.values()) {
      if (!s.soldier || !hostile(ctx.state, owner, s.owner)) continue
      if (s.inside === b.id || distance(s, b) <= 6) {
        const effects = (s.effects ??= [])
        const existing = effects.find(ef => ef.kind === 'fear')
        if (existing) { existing.until = Math.max(existing.until, until); existing.caster = owner }
        else if (effects.length < 8) effects.push({ kind: 'fear', until, caster: owner })
        s.soldier.cooldown = Math.max(s.soldier.cooldown, 15)
      }
    }
  }
}

function hitBuilding(ctx: Context, b: Building, owner: number, kind: SiegeEngine['kind'], damage: number) {
  b.health = Math.max(0, (b.health ?? maxBuildingHealth(ctx, b)) - damage)
  if (ctx.state.combatRules?.factionSiegeEffects) applyFactionSiegeImpact(ctx, b, owner, kind, damage)
  emit(ctx, { player: owner, type: 'siege-hit', text: `${kind} hit enemy ${ruleOf(ctx, b).name}`, entity: b.id, tile: doorOf(ctx, b) })
  if (!b.health) destroyBuildingBySiege(ctx, b, owner)
}

const weapons = { boulder: 'catapult', bolt: 'ballista', cannonball: 'cannon', wave: 'war-gong' } as const

/** Resolve siege shots before the military pass retires this tick's projectiles.
 * The engine can move, stop, or be destroyed while its last shot is in flight. */
export function landSiegeShots(ctx: Context): void {
  if (ctx.rules.siegeDamage !== 'impact') return
  for (const p of ctx.state.projectiles ?? []) {
    if (!p.kind || p.kind === 'arrow' || p.arrives > ctx.state.tick) continue
    const b = ctx.state.buildings.get(p.target)
    if (b && hostile(ctx.state, p.owner, b.owner)) hitBuilding(ctx, b, p.owner, weapons[p.kind], p.damage)
  }
}

/** The siege pass for one tick: advance siege halls, movement, resupply, bombardment, and enemy melee defense. */
export function tickSiege(ctx: Context): void {
  tickSiegeHalls(ctx)
  const list = ctx.state.siege
  if (!list?.length) return
  let ordered: SiegeEngine[] = list
  if (list.length > 1) {
    orderedSiegeScratch.length = list.length
    for (let i = 0; i < list.length; i++) orderedSiegeScratch[i] = list[i]!
    orderedSiegeScratch.sort((a, c) => a.id - c.id)
    ordered = orderedSiegeScratch
  }
  const { width, height } = ctx.state.map
  for (let i = 0; i < ordered.length; i++) {
    const e = ordered[i]!
    const rule = siegeRuleFor(ctx, e.kind)
    if (!rule) continue
    if (e.cooldown > 0) e.cooldown--
    moveSiege(ctx, e, rule)
    if (e.next >= 0) continue

    if (e.resupply) { resupplyStep(ctx, e, rule); continue }

    if (e.attack) {
      if (inPeacetime(ctx.state)) { halt(e); continue }
      const b = ctx.state.buildings.get(e.attack)
      if (!b || b.owner === e.owner || (ctx.rules.diplomacyConsent === 'mutual' && !hostile(ctx.state, e.owner, b.owner))) { e.attack = 0; e.path = []; continue }
      if (e.ammo <= 0) {
        if (!e.outOfAmmoReported) {
          e.outOfAmmoReported = true
          emit(ctx, { player: e.owner, type: 'siege-out-of-ammo', text: `${e.kind} is out of ${rule.ammoGood}`, entity: e.id, tile: tileOf(ctx, e) })
        }
        e.path = []
        continue
      }
      const d = distance(e, b)
      if (d >= rule.range[0] && d <= rule.range[1]) {
        e.path = []
        if (e.cooldown === 0) {
          e.dir = facing(e, b)
          e.ammo -= 1
          e.cooldown = rule.reloadTicks
          const shotKind = e.kind === 'catapult' ? 'boulder' : e.kind === 'ballista' ? 'bolt' : e.kind === 'cannon' ? 'cannonball' : 'wave'
          ;(ctx.state.projectiles ??= []).push({
            id: nextId(ctx), owner: e.owner, from: tileOf(ctx, e), to: doorOf(ctx, b), target: b.id, damage: ctx.rules.siegeDamage === 'impact' ? rule.damage : 0,
            fired: ctx.state.tick, arrives: ctx.state.tick + 4 + Math.max(2, d) * 2, kind: shotKind,
          })
          if (!ctx.rules.siegeDamage) {
            hitBuilding(ctx, b, e.owner, e.kind, rule.damage)
            if (b.health === 0) e.attack = 0
          }
        }
        continue
      }
      if (d < rule.range[0]) {
        // Too close to fire: back away one tile at a time, and say so when there is nowhere to go.
        if (e.path.length) continue
        let away = -1, bestDist = d
        for (let dir = 0; dir < 6; dir++) {
          const nx = e.x + DIR_DX[dir]!, ny = e.y + DIR_DY[dir]!
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const t = ny * width + nx
          if (!siegePassable(ctx, t)) continue
          const nd = hexDist(nx, ny, b.x, b.y)
          if (nd > bestDist || (nd === bestDist && away >= 0 && t < away)) { bestDist = nd; away = t }
        }
        if (away < 0) {
          e.attack = 0
          emit(ctx, { player: e.owner, type: 'siege-blocked', text: `${e.kind} is too close to enemy ${ruleOf(ctx, b).name} and cannot back away`, entity: e.id })
        }
        else e.path = [away]
        continue
      }
      if (!e.path.length) {
        const path = siegeRoute(ctx, tileOf(ctx, e), tileOf(ctx, b), rule.range[1], rule.routeLimit)
        if (!path) {
          e.attack = 0
          emit(ctx, { player: e.owner, type: 'siege-blocked', text: `${e.kind} could not route to enemy ${ruleOf(ctx, b).name}`, entity: e.id })
          continue
        }
        e.path = path
      }
      continue
    }

    if (e.order >= 0) {
      if (tileOf(ctx, e) === e.order) { e.order = NO_ORDER; e.path = []; continue }
      if (!e.path.length) {
        const path = siegeRoute(ctx, tileOf(ctx, e), e.order, 0, rule.routeLimit)
        if (!path) {
          e.order = NO_ORDER
          emit(ctx, { player: e.owner, type: 'siege-blocked', text: `${e.kind} cannot cross forests, stones or mountains to reach that tile`, entity: e.id })
          continue
        }
        e.path = path
      }
    }
  }
  // A target can fall to a later engine in this very tick, or be
  // demolished while attackers are moving. Never serialize a dangling order.
  if (ctx.rules.siegeSupply === 'queued') {
    for (let i = 0; i < list.length; i++) {
      const e = list[i]!
      if (!e.attack) continue
      const target = ctx.state.buildings.get(e.attack)
      if (!target || !hostile(ctx.state, e.owner, target.owner)) halt(e)
    }
  }
  // Remove destroyed siege engines if any reached 0 health.
  let write = 0
  for (let i = 0; i < list.length; i++) {
    const e = list[i]!
    if (e.health > 0) list[write++] = e
  }
  list.length = write
}
