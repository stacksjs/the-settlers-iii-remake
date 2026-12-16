import type { Context } from './context'
import type { Direction, Point } from './geometry'
import type { SiegeRule } from './rules'
import type { Building, SiegeEngine } from './state'
import { changed, doorOf, emit, footprint, markFootprint, nextId, objectAt, passable, pointAt, prune, record, ruleOf, terrainAt, tileOf } from './context'
import { DIRECTIONS, directionBetween, distance, inside, neighbours, pointOf } from './geometry'
import { terrainIs } from './landscapes'
import { hostile } from './diplomacy'
import { cancelJobsFor, moveStackGoodsToGround, slot } from './logistics'
import { redraw } from './military'
import { templeLost } from './religion'
import { release } from './workforce'

const NO_ORDER = -1

/** Structural health of a building before siege damage. */
export function maxBuildingHealth(ctx: Context, b: Building): number {
  const rule = ruleOf(ctx, b)
  if (b.type === 'castle') return 200
  if (b.type === 'large-tower') return 140
  if (rule.military) return 100
  return 80
}

/** Siege rule matching a siege engine kind in the current rules profile. */
export function siegeRuleFor(ctx: Context, kind: SiegeEngine['kind']): SiegeRule | undefined {
  return ctx.rules.buildings.find(b => b.siege?.kind === kind)?.siege
}

/**
 * Manual (Instruments of War): siege engines are large and cannot cross
 * forests, stone fields, mountains, swamps, or water.
 */
export function siegePassable(ctx: Context, tile: number): boolean {
  if (!passable(ctx, tile)) return false
  const t = terrainAt(ctx, tile)
  if (t.water || terrainIs(t, 'mountain') || t.id === 'swamp' || t.id === 'moor') return false
  if (objectAt(ctx, tile)) return false
  // Refuse narrow gaps inside forests or boulder fields (2+ adjacent blocking map objects).
  let blockingAround = 0
  for (const n of neighbours(ctx.state.map, tile)) {
    if (objectAt(ctx, n)?.blocks) blockingAround++
    if (blockingAround >= 2) return false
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
export function siegeRoute(ctx: Context, from: number, goal: number, stopWithin = 0, limit = 12_000): number[] | null {
  const map = ctx.state.map
  const goalPoint = pointOf(map, goal)
  if (distance(pointOf(map, from), goalPoint) <= stopWithin) return []
  if (stopWithin === 0 && !siegePassable(ctx, goal)) return null
  const gScore = new Map<number, number>([[from, 0]])
  const came = new Map<number, number>()
  const closed = new Set<number>()
  const heap: [number, number][] = [[distance(pointOf(map, from), goalPoint), from]]
  let expanded = 0
  const push = (item: [number, number]): void => {
    heap.push(item)
    for (let i = heap.length - 1; i > 0;) {
      const p = (i - 1) >> 1
      if (heap[p]![0] <= heap[i]![0]) break
      ;[heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p
    }
  }
  const pop = (): [number, number] => {
    const top = heap[0]!, last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      for (let i = 0;;) {
        const l = i * 2 + 1, r = l + 1
        let s = i
        if (l < heap.length && heap[l]![0] < heap[s]![0]) s = l
        if (r < heap.length && heap[r]![0] < heap[s]![0]) s = r
        if (s === i) break
        ;[heap[i], heap[s]] = [heap[s]!, heap[i]!]; i = s
      }
    }
    return top
  }
  while (heap.length && expanded < limit) {
    const [, cur] = pop()
    if (closed.has(cur)) continue
    closed.add(cur); expanded++
    if (distance(pointOf(map, cur), goalPoint) <= stopWithin) {
      const path: number[] = []
      for (let t = cur; t !== from; t = came.get(t)!) path.push(t)
      path.reverse()
      return path
    }
    const baseG = gScore.get(cur)!
    for (const next of neighbours(map, cur)) {
      if (closed.has(next)) continue
      const step = siegeStepCost(ctx, cur, next)
      if (!Number.isFinite(step)) continue
      const g = baseG + step
      if (g < (gScore.get(next) ?? Infinity)) {
        gScore.set(next, g); came.set(next, cur)
        push([g + distance(pointOf(map, next), goalPoint), next])
      }
    }
  }
  return null
}

function freeSiegeTileNear(ctx: Context, origin: number): number | null {
  const seen = new Set([origin]), queue = [origin]
  const occupied = new Set((ctx.state.siege ?? []).map(e => tileOf(ctx, e)))
  for (let i = 0; i < queue.length && i < 400; i++) {
    const at = queue[i]!
    if (siegePassable(ctx, at) && !occupied.has(at)) return at
    for (const n of neighbours(ctx.state.map, at)) if (!seen.has(n)) { seen.add(n); queue.push(n) }
  }
  return null
}

function facing(from: Point, to: Point): Direction {
  let best = 0
  for (let d = 1; d < 6; d++) {
    if (distance({ x: from.x + DIRECTIONS[d]![0], y: from.y + DIRECTIONS[d]![1] }, to) < distance({ x: from.x + DIRECTIONS[best]![0], y: from.y + DIRECTIONS[best]![1] }, to)) best = d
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
  if (value.type === 'attack-siege') {
    const b = ctx.state.buildings.get(value.building as number)
    const seen = ctx.state.players.find(p => p.id === player)!.visible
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

/** Orders a siege engine to load physical ammunition from its player's available stock. */
export function orderResupplySiege(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const e = ctx.state.siege?.find(eng => eng.id === value.siege)
  if (!e || e.owner !== player) return 'Choose one of your siege engines.'
  const rule = siegeRuleFor(ctx, e.kind)
  if (!rule) return 'These rules have no siege engines.'
  if (e.ammo >= rule.maxAmmo) return 'This siege engine already has full ammunition.'
  e.resupply = true
  e.attack = 0; e.order = NO_ORDER; e.path = []; delete e.outOfAmmoReported
  return null
}

function destroyBuildingBySiege(ctx: Context, b: Building, attacker: number): void {
  const rule = ruleOf(ctx, b), door = doorOf(ctx, b)
  cancelJobsFor(ctx, b, 'building destroyed by siege')
  for (const s of [...ctx.state.settlers.values()]) {
    if (s.workplace === b.id || s.inside === b.id) release(ctx, s, 'building destroyed by siege')
    if (s.soldier?.garrison === b.id) { s.soldier.garrison = 0; if (s.program?.kind === 'garrison') s.program = null }
  }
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
  for (const b of [...ctx.state.buildings.values()].sort((a, c) => a.id - c.id)) {
    const siege = ruleOf(ctx, b).siege
    if (!siege || b.phase !== 'active' || b.suspended || !(b.siegeQueue ?? 0)) continue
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
    const path = siegeRoute(ctx, tileOf(ctx, e), source.tile, 2)
    if (!path) {
      delete e.resupply
      emit(ctx, { player: e.owner, type: 'siege-blocked', text: `${e.kind} could not reach ${rule.ammoGood} for resupply`, entity: e.id })
      return
    }
    e.path = path
  }
}

/** The siege pass for one tick: advance siege halls, movement, resupply, bombardment, and enemy melee defense. */
export function tickSiege(ctx: Context): void {
  tickSiegeHalls(ctx)
  const list = ctx.state.siege
  if (!list?.length) return
  for (const e of [...list].sort((a, c) => a.id - c.id)) {
    const rule = siegeRuleFor(ctx, e.kind)
    if (!rule) continue
    if (e.cooldown > 0) e.cooldown--
    moveSiege(ctx, e, rule)
    if (e.next >= 0) continue

    if (e.resupply) { resupplyStep(ctx, e, rule); continue }

    if (e.attack) {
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
            id: nextId(ctx), owner: e.owner, from: tileOf(ctx, e), to: doorOf(ctx, b), target: b.id, damage: 0,
            fired: ctx.state.tick, arrives: ctx.state.tick + 4 + Math.max(2, d) * 2, kind: shotKind,
          })
          const current = b.health ?? maxBuildingHealth(ctx, b)
          b.health = Math.max(0, current - rule.damage)
          emit(ctx, { player: e.owner, type: 'siege-hit', text: `${e.kind} hit enemy ${ruleOf(ctx, b).name}`, entity: b.id, tile: doorOf(ctx, b) })
          if (b.health <= 0) {
            destroyBuildingBySiege(ctx, b, e.owner)
            e.attack = 0
          }
        }
        continue
      }
      if (d < rule.range[0]) {
        // Too close to fire: back away one tile at a time, and say so when there is nowhere to go.
        if (e.path.length) continue
        const away = neighbours(ctx.state.map, tileOf(ctx, e)).filter(t => siegePassable(ctx, t) && distance(pointAt(ctx, t), b) > d).sort((x, y) => distance(pointAt(ctx, y), b) - distance(pointAt(ctx, x), b) || x - y)[0]
        if (away === undefined) {
          e.attack = 0
          emit(ctx, { player: e.owner, type: 'siege-blocked', text: `${e.kind} is too close to enemy ${ruleOf(ctx, b).name} and cannot back away`, entity: e.id })
        }
        else e.path = [away]
        continue
      }
      if (!e.path.length) {
        const path = siegeRoute(ctx, tileOf(ctx, e), tileOf(ctx, b), rule.range[1])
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
        const path = siegeRoute(ctx, tileOf(ctx, e), e.order, 0)
        if (!path) {
          e.order = NO_ORDER
          emit(ctx, { player: e.owner, type: 'siege-blocked', text: `${e.kind} cannot cross forests, stones or mountains to reach that tile`, entity: e.id })
          continue
        }
        e.path = path
      }
    }
  }
  // Remove destroyed siege engines if any reached 0 health.
  ctx.state.siege = list.filter(e => e.health > 0)
}
