import type { Context } from './context'
import type { ObjectRule, TerrainRule } from './rules'
import { passable, terrainAt } from './context'
import { distance, neighbours, pointOf } from './geometry'

export type Route = { ok: true, path: number[], cost: number, expanded: number } | { ok: false, reason: 'unreachable' | 'search-limit' | 'invalid', expanded: number }
/** Read-only prospective knowledge. Actual movement omits this and uses the world. */
export interface RoutingSurface { height: (tile: number) => number, terrain: (tile: number) => TerrainRule, object: (tile: number) => ObjectRule | null, building: (tile: number) => boolean }
export interface RouteOptions {
  /** Owner whose territory restricts the route; 0 allows any land. */
  territory?: number
  /** Tiles treated as blocked for this search, such as occupied tiles near a jam. */
  avoid?: ReadonlySet<number>
  /** Restrict a prospective route to known tiles without exposing unexplored terrain. */
  allowed?: (tile: number) => boolean
  /** Accept any tile adjacent to the goal when the goal itself is blocked (trees, stones). */
  adjacent?: boolean
  /** Stop on any reachable tile within this many steps of the target. */
  within?: number
  /** End on the cheapest reachable tile of this player, ignoring the point goal. */
  destinationOwner?: number
  limit?: number
  surface?: RoutingSurface
}

/** Ticks to step between two neighbouring tiles, or Infinity when the climb is too steep. */
export function stepCost(ctx: Context, from: number, to: number, surface?: RoutingSurface): number {
  const { movement } = ctx.rules, climb = Math.abs(surface ? surface.height(to) - surface.height(from) : ctx.state.map.elevation[to]! - ctx.state.map.elevation[from]!)
  if (climb > movement.maxClimb) return Infinity
  return movement.ticksPerStep * (surface ? surface.terrain(to) : terrainAt(ctx, to)).moveCost + climb * movement.slopeTicks
}
const traversable = (ctx: Context, tile: number, surface?: RoutingSurface): boolean => surface ? surface.terrain(tile).walkable && !surface.object(tile)?.blocks && !surface.building(tile) : passable(ctx, tile)

export function enterable(ctx: Context, tile: number, territory = 0, goal = -1, surface?: RoutingSurface): boolean {
  if (territory && ctx.state.map.owner[tile] !== territory) return false
  if (surface) return traversable(ctx, tile, surface)
  if (passable(ctx, tile)) return true
  // A building door is reachable even though the footprint is not.
  return tile === goal && terrainAt(ctx, tile).walkable && ctx.index.buildingAt[tile] === 0 && !(ctx.objects[ctx.state.map.object[tile]! - 1]?.blocks)
}

function landPathCache(ctx: Context): NonNullable<Context['landPaths']> {
  if (ctx.landPaths?.navigation !== ctx.state.navigation)
    ctx.landPaths = { navigation: ctx.state.navigation, players: new Map(), failedMoves: new Map() }
  return ctx.landPaths
}

// Navigation changes on terrain, buildings and capture. Border expansion
// invalidates the cache separately, including individual pioneer steps.
export function cachedReach(ctx: Context, owner: number): (from: number, to: number) => boolean {
  const { state } = ctx, cache = landPathCache(ctx)
  const paths = cache.players.get(owner) ?? new Map<number, boolean>()
  cache.players.set(owner, paths)
  return (from, to) => {
    const key = from * state.map.owner.length + to
    const known = paths.get(key)
    if (known !== undefined) return known
    const ok = route(ctx, from, to, { territory: owner }).ok
    if (paths.size >= 4096) paths.clear()
    paths.set(key, ok)
    return ok
  }
}

/**
 * Planned settler movement search, sharing failed searches until walkability or
 * territory changes. Never persisted so cold restores produce identical ticks.
 */
export function movementRoute(ctx: Context, from: number, goal: number, territory = 0, adjacent = false, within?: number): Route {
  const { failedMoves } = landPathCache(ctx)
  const key = `${territory}:${adjacent ? 1 : 0}:${within ?? 0}:${from}:${goal}`
  const failed = failedMoves.get(key)
  if (failed) return failed
  const result = route(ctx, from, goal, { territory, adjacent, within })
  if (!result.ok) {
    if (failedMoves.size >= 4096) failedMoves.clear()
    failedMoves.set(key, result)
  }
  return result
}

/** One bounded component pass through the router's ordinary traversable edges. */
export function reachableTiles(ctx: Context, from: number, options: Pick<RouteOptions, 'territory' | 'avoid' | 'allowed' | 'surface'> = {}): ReadonlySet<number> {
  const map = ctx.state.map, allowed = (tile: number): boolean => options.allowed?.(tile) ?? true
  const found = new Set<number>()
  if (!Number.isInteger(from) || from < 0 || from >= map.width * map.height || !allowed(from)) return found
  const queue = [from]
  found.add(from)
  for (let i = 0; i < queue.length; i++) {
    const tile = queue[i]!
    for (const next of neighbours(map, tile)) {
      if (found.has(next) || !allowed(next) || options.avoid?.has(next) || !enterable(ctx, next, options.territory, -1, options.surface) || !Number.isFinite(stepCost(ctx, tile, next, options.surface))) continue
      found.add(next); queue.push(next)
    }
  }
  return found
}

/** Deterministic bounded A*. Ties break on estimated remaining cost, then tile index. */
export function route(ctx: Context, from: number, goal: number, options: RouteOptions = {}): Route {
  const map = ctx.state.map, size = map.width * map.height
  if (!Number.isInteger(from) || !Number.isInteger(goal) || from < 0 || goal < 0 || from >= size || goal >= size) return { ok: false, reason: 'invalid', expanded: 0 }
  const limit = options.limit ?? ctx.rules.movement.searchLimit, territory = options.territory ?? 0
  const allowed = (tile: number): boolean => options.allowed?.(tile) ?? true
  if (!allowed(from)) return { ok: false, reason: 'unreachable', expanded: 0 }
  const goals = new Set<number>(options.adjacent ? neighbours(map, goal).filter(t => allowed(t) && (t === from || enterable(ctx, t, territory, -1, options.surface))) : [goal])
  if (options.adjacent && traversable(ctx, goal, options.surface) && allowed(goal)) goals.add(goal)
  if (options.destinationOwner ? map.owner[from] === options.destinationOwner : goals.has(from)) return { ok: true, path: [], cost: 0, expanded: 0 }
  const target = pointOf(map, goal), minimum = ctx.rules.movement.ticksPerStep
  const g = new Map<number, number>([[from, 0]]), parent = new Map<number, number>()
  const heap: [number, number, number][] = []
  const push = (item: [number, number, number]): void => {
    heap.push(item)
    for (let i = heap.length - 1; i > 0;) { const p = (i - 1) >> 1; if (less(heap[i]!, heap[p]!)) { [heap[i], heap[p]] = [heap[p]!, heap[i]!]; i = p } else break }
  }
  const pop = (): [number, number, number] => {
    const top = heap[0]!, last = heap.pop()!
    if (heap.length) {
      heap[0] = last
      for (let i = 0; ;) {
        const l = i * 2 + 1, r = l + 1
        let m = i
        if (l < heap.length && less(heap[l]!, heap[m]!)) m = l
        if (r < heap.length && less(heap[r]!, heap[m]!)) m = r
        if (m === i) break
        ;[heap[i], heap[m]] = [heap[m]!, heap[i]!]; i = m
      }
    }
    return top
  }
  const estimate = (tile: number): number => options.destinationOwner ? 0 : Math.max(0, distance(pointOf(map, tile), target) - (options.within ?? 0)) * minimum
  push([estimate(from), estimate(from), from])
  let expanded = 0
  while (heap.length) {
    const [f, h, tile] = pop()
    const cost = g.get(tile)!
    if (f - h > cost) continue
    if (options.destinationOwner ? map.owner[tile] === options.destinationOwner : goals.has(tile) || (options.within && h === 0)) {
      const path: number[] = []
      for (let at = tile; at !== from; at = parent.get(at)!) path.push(at)
      return { ok: true, path: path.reverse(), cost, expanded }
    }
    if (++expanded > limit) return { ok: false, reason: 'search-limit', expanded }
    for (const next of neighbours(map, tile)) {
      if (!allowed(next) || options.avoid?.has(next) || !enterable(ctx, next, territory, !options.destinationOwner && goals.has(next) ? next : -1, options.surface)) continue
      const step = stepCost(ctx, tile, next, options.surface)
      if (step === Infinity) continue
      const total = cost + step
      if (total < (g.get(next) ?? Infinity)) { g.set(next, total); parent.set(next, tile); const e = estimate(next); push([total + e, e, next]) }
    }
  }
  return { ok: false, reason: 'unreachable', expanded }
}

function less(a: [number, number, number], b: [number, number, number]): boolean {
  return a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2]
}
