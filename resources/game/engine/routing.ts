import type { Context } from './context'
import type { ObjectRule, TerrainRule } from './rules'
import { passable, terrainAt } from './context'
import { DIRECTIONS } from './geometry'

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

const DX = new Int8Array(DIRECTIONS.map(d => d[0]))
const DY = new Int8Array(DIRECTIONS.map(d => d[1]))

// Reusable generation-stamped scratch buffers avoid per-search Map/tuple GC.
let routeStamp = 0
let routeGStamp = new Uint32Array(0)
let routeGScore = new Float64Array(0)
let routeParent = new Int32Array(0)
let heapF = new Float64Array(1024)
let heapH = new Float64Array(1024)
let heapT = new Int32Array(1024)
let routeBusy = false

let reachStamp = 0
let reachVisited = new Uint32Array(0)
let reachQueue = new Int32Array(0)
let reachBusy = false

/** Ticks to step between two neighbouring tiles, or Infinity when the climb is too steep. */
export function stepCost(ctx: Context, from: number, to: number, surface?: RoutingSurface): number {
  const { movement } = ctx.rules, climb = Math.abs(surface ? surface.height(to) - surface.height(from) : ctx.state.map.elevation[to]! - ctx.state.map.elevation[from]!)
  if (climb > movement.maxClimb) return Infinity
  return movement.ticksPerStep * (surface ? surface.terrain(to) : terrainAt(ctx, to)).moveCost + climb * movement.slopeTicks
}
const traversable = (ctx: Context, tile: number, surface?: RoutingSurface): boolean => surface ? surface.terrain(tile).walkable && !surface.object(tile)?.blocks && !surface.building(tile) : passable(ctx, tile)

// eslint-disable-next-line pickier/no-unused-vars
export function enterable(ctx: Context, tile: number, territory = 0, goal = -1, surface?: RoutingSurface): boolean {
  const map = ctx.state.map
  if (territory && map.owner[tile] !== territory) return false
  if (surface) return traversable(ctx, tile, surface)
  if (ctx.index.buildingAt[tile] !== 0) return false
  if (!ctx.terrain[map.terrain[tile]!]!.walkable) return false
  const obj = map.object[tile]!
  return obj === 0 || !ctx.objects[obj - 1]!.blocks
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
  let paths = cache.players.get(owner)
  if (!paths) {
    paths = new Map<number, boolean>()
    cache.players.set(owner, paths)
  }
  const mapLen = state.map.owner.length
  return (from, to) => {
    const key = from * mapLen + to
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
  const map = ctx.state.map, { width, height } = map, size = width * height
  const allowed = options.allowed, avoid = options.avoid, surface = options.surface, territory = options.territory ?? 0
  const found = new Set<number>()
  if (!Number.isInteger(from) || from < 0 || from >= size || (allowed && !allowed(from))) return found
  const reuse = !reachBusy
  let visited: Uint32Array, queue: Int32Array, stamp: number
  if (reuse) {
    reachBusy = true
    if (reachVisited.length < size) { reachVisited = new Uint32Array(size); reachQueue = new Int32Array(size); reachStamp = 0 }
    if (++reachStamp === 0xffffffff) { reachVisited.fill(0); reachStamp = 1 }
    visited = reachVisited; queue = reachQueue; stamp = reachStamp
  }
  else {
    visited = new Uint32Array(size); queue = new Int32Array(size); stamp = 1
  }
  try {
    const ownerArr = map.owner, elevArr = map.elevation, terrainArr = map.terrain, objArr = map.object
    const bldArr = ctx.index.buildingAt, terrains = ctx.terrain, objects = ctx.objects, maxClimb = ctx.rules.movement.maxClimb
    let head = 0, tail = 0
    visited[from] = stamp; queue[tail++] = from; found.add(from)
    while (head < tail) {
      const tile = queue[head++]!
      const tx = tile % width, ty = (tile - tx) / width
      const fromH = surface ? surface.height(tile) : elevArr[tile]!
      for (let d = 0; d < 6; d++) {
        const nx = tx + DX[d]!, ny = ty + DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (visited[next] === stamp) continue
        if (allowed && !allowed(next)) continue
        if (avoid && avoid.has(next)) continue
        if (territory && ownerArr[next] !== territory) continue
        if (surface) {
          if (!traversable(ctx, next, surface)) continue
          if (Math.abs(surface.height(next) - fromH) > maxClimb) continue
        }
        else {
          if (bldArr[next] !== 0 || !terrains[terrainArr[next]!]!.walkable) continue
          const objIdx = objArr[next]!
          if (objIdx !== 0 && objects[objIdx - 1]!.blocks) continue
          const diff = elevArr[next]! - fromH
          if (diff > maxClimb || diff < -maxClimb) continue
        }
        visited[next] = stamp; queue[tail++] = next; found.add(next)
      }
    }
    return found
  }
  finally {
    if (reuse) reachBusy = false
  }
}

/** Deterministic bounded A*. Ties break on estimated remaining cost, then tile index. */
export function route(ctx: Context, from: number, goal: number, options: RouteOptions = {}): Route {
  const map = ctx.state.map, { width, height } = map, size = width * height
  if (!Number.isInteger(from) || !Number.isInteger(goal) || from < 0 || goal < 0 || from >= size || goal >= size) return { ok: false, reason: 'invalid', expanded: 0 }
  const limit = options.limit ?? ctx.rules.movement.searchLimit, territory = options.territory ?? 0
  const allowed = options.allowed, avoid = options.avoid, surface = options.surface
  const destinationOwner = options.destinationOwner, within = options.within ?? 0
  if (allowed && !allowed(from)) return { ok: false, reason: 'unreachable', expanded: 0 }
  const targetX = goal % width, targetY = (goal - targetX) / width
  // Adjacent goal sets hold at most 7 tiles (6 hex neighbours + goal itself).
  let adjCount = -1
  let adj0 = -1, adj1 = -1, adj2 = -1, adj3 = -1, adj4 = -1, adj5 = -1, adj6 = -1
  if (options.adjacent) {
    adjCount = 0
    for (let d = 0; d < 6; d++) {
      const nx = targetX + DX[d]!, ny = targetY + DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const t = ny * width + nx
      if ((!allowed || allowed(t)) && (t === from || enterable(ctx, t, territory, -1, surface))) {
        if (adjCount === 0) adj0 = t
        else if (adjCount === 1) adj1 = t
        else if (adjCount === 2) adj2 = t
        else if (adjCount === 3) adj3 = t
        else if (adjCount === 4) adj4 = t
        else adj5 = t
        adjCount++
      }
    }
    if (traversable(ctx, goal, surface) && (!allowed || allowed(goal))) {
      if (adjCount === 0) adj0 = goal
      else if (adjCount === 1) adj1 = goal
      else if (adjCount === 2) adj2 = goal
      else if (adjCount === 3) adj3 = goal
      else if (adjCount === 4) adj4 = goal
      else if (adjCount === 5) adj5 = goal
      else adj6 = goal
      adjCount++
    }
  }
  const isGoal = (tile: number): boolean => {
    if (adjCount < 0) return tile === goal
    return (adjCount > 0 && tile === adj0)
      || (adjCount > 1 && tile === adj1)
      || (adjCount > 2 && tile === adj2)
      || (adjCount > 3 && tile === adj3)
      || (adjCount > 4 && tile === adj4)
      || (adjCount > 5 && tile === adj5)
      || (adjCount > 6 && tile === adj6)
  }
  if (destinationOwner ? map.owner[from] === destinationOwner : isGoal(from)) return { ok: true, path: [], cost: 0, expanded: 0 }

  const { maxClimb, ticksPerStep, slopeTicks } = ctx.rules.movement
  const ownerArr = map.owner, elevArr = map.elevation, terrainArr = map.terrain, objArr = map.object
  const bldArr = ctx.index.buildingAt, terrains = ctx.terrain, objects = ctx.objects

  const reuse = !routeBusy
  let gStamp: Uint32Array, gScore: Float64Array, parent: Int32Array, stamp: number
  let hF: Float64Array, hH: Float64Array, hT: Int32Array
  if (reuse) {
    routeBusy = true
    if (routeGStamp.length < size) {
      routeGStamp = new Uint32Array(size); routeGScore = new Float64Array(size); routeParent = new Int32Array(size); routeStamp = 0
    }
    if (++routeStamp === 0xffffffff) { routeGStamp.fill(0); routeStamp = 1 }
    gStamp = routeGStamp; gScore = routeGScore; parent = routeParent; stamp = routeStamp
    hF = heapF; hH = heapH; hT = heapT
  }
  else {
    gStamp = new Uint32Array(size); gScore = new Float64Array(size); parent = new Int32Array(size); stamp = 1
    hF = new Float64Array(1024); hH = new Float64Array(1024); hT = new Int32Array(1024)
  }

  try {
    let heapSize = 0
    const push = (f: number, h: number, t: number): void => {
      if (heapSize === hT.length) {
        const cap = hT.length * 2
        const nf = new Float64Array(cap), nh = new Float64Array(cap), nt = new Int32Array(cap)
        nf.set(hF); nh.set(hH); nt.set(hT)
        hF = nf; hH = nh; hT = nt
        if (reuse) { heapF = nf; heapH = nh; heapT = nt }
      }
      let i = heapSize++
      while (i > 0) {
        const p = (i - 1) >> 1
        const pf = hF[p]!, ph = hH[p]!, pt = hT[p]!
        if (f < pf || (f === pf && (h < ph || (h === ph && t < pt)))) {
          hF[i] = pf; hH[i] = ph; hT[i] = pt; i = p
        }
        else break
      }
      hF[i] = f; hH[i] = h; hT[i] = t
    }

    const estimateXY = (x: number, y: number): number => {
      if (destinationOwner) return 0
      const dx = targetX - x, dy = targetY - y
      const d = (dx >= 0) === (dy >= 0) ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy)) : Math.abs(dx) + Math.abs(dy)
      return d > within ? (d - within) * ticksPerStep : 0
    }

    gStamp[from] = stamp; gScore[from] = 0
    const fromX = from % width, fromY = (from - fromX) / width
    const h0 = estimateXY(fromX, fromY)
    push(h0, h0, from)
    let expanded = 0

    while (heapSize > 0) {
      const f = hF[0]!, h = hH[0]!, tile = hT[0]!
      const last = --heapSize
      if (last > 0) {
        const lf = hF[last]!, lh = hH[last]!, lt = hT[last]!
        let i = 0
        for (;;) {
          const l = (i << 1) + 1
          if (l >= last) break
          const r = l + 1
          let m = l, mf = hF[l]!, mh = hH[l]!, mt = hT[l]!
          if (r < last) {
            const rf = hF[r]!, rh = hH[r]!, rt = hT[r]!
            if (rf < mf || (rf === mf && (rh < mh || (rh === mh && rt < mt)))) { m = r; mf = rf; mh = rh; mt = rt }
          }
          if (mf < lf || (mf === lf && (mh < lh || (mh === lh && mt < lt)))) {
            hF[i] = mf; hH[i] = mh; hT[i] = mt; i = m
          }
          else break
        }
        hF[i] = lf; hH[i] = lh; hT[i] = lt
      }

      const cost = gScore[tile]!
      if (f - h > cost) continue
      if (destinationOwner ? ownerArr[tile] === destinationOwner : isGoal(tile) || (within > 0 && h === 0)) {
        const path: number[] = []
        for (let at = tile; at !== from; at = parent[at]!) path.push(at)
        return { ok: true, path: path.reverse(), cost, expanded }
      }
      if (++expanded > limit) return { ok: false, reason: 'search-limit', expanded }

      const tx = tile % width, ty = (tile - tx) / width
      const fromH = surface ? surface.height(tile) : elevArr[tile]!
      for (let d = 0; d < 6; d++) {
        const nx = tx + DX[d]!, ny = ty + DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (allowed && !allowed(next)) continue
        if (avoid && avoid.has(next)) continue
        if (territory && ownerArr[next] !== territory) continue
        let step: number
        if (surface) {
          if (!traversable(ctx, next, surface)) continue
          const climb = Math.abs(surface.height(next) - fromH)
          if (climb > maxClimb) continue
          step = ticksPerStep * surface.terrain(next).moveCost + climb * slopeTicks
        }
        else {
          if (bldArr[next] !== 0) continue
          const tRule = terrains[terrainArr[next]!]!
          if (!tRule.walkable) continue
          const objIdx = objArr[next]!
          if (objIdx !== 0 && objects[objIdx - 1]!.blocks) continue
          let climb = elevArr[next]! - fromH
          if (climb < 0) climb = -climb
          if (climb > maxClimb) continue
          step = ticksPerStep * tRule.moveCost + climb * slopeTicks
        }
        const total = cost + step
        if (gStamp[next] !== stamp || total < gScore[next]!) {
          gStamp[next] = stamp; gScore[next] = total; parent[next] = tile
          const e = estimateXY(nx, ny)
          push(total + e, e, next)
        }
      }
    }
    return { ok: false, reason: 'unreachable', expanded }
  }
  finally {
    if (reuse) routeBusy = false
  }
}
