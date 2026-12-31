import type { Context } from './context'
import type { ObjectRule, TerrainRule } from './rules'
import { EMPTY_TILE_SET, TileBitSet } from './tile-set'
import { passable, terrainAt } from './context'
import { DIRECTIONS } from './geometry'

export type Route = { ok: true, path: number[], cost: number, expanded: number } | { ok: false, reason: 'unreachable' | 'search-limit' | 'invalid', expanded: number }
/** Read-only prospective knowledge. Actual movement omits this and uses the world. */
export interface RoutingSurface {
  height: (tile: number) => number
  terrain: (tile: number) => TerrainRule
  object: (tile: number) => ObjectRule | null
  building: (tile: number) => boolean
  /** Optional typed-array backing for zero-closure perceived routing inside tight loops. */
  raw?: {
    visible: Uint8Array
    explored: Uint8Array
    memTerrain: Uint8Array
    memElevation: Uint8Array
    memObject: Uint8Array
    buildings: Uint8Array
  }
}
export interface RouteOptions {
  /** Owner whose territory restricts the route; 0 allows any land. */
  territory?: number
  /** Tiles treated as blocked for this search, such as occupied tiles near a jam. */
  avoid?: ReadonlySet<number>
  /** Restrict a prospective route to known tiles without exposing unexplored terrain. */
  allowed?: (tile: number) => boolean
  /** Fast typed-array equivalent of `allowed` (tile allowed iff `allowedMask[tile] === 1`). */
  allowedMask?: Uint8Array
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
const DIR_OFF = new Int32Array(6)
let dirOffWidth = -1
function dirOffsetsFor(width: number): Int32Array {
  if (dirOffWidth !== width) {
    dirOffWidth = width
    for (let d = 0; d < 6; d++) DIR_OFF[d] = DX[d]! + DY[d]! * width
  }
  return DIR_OFF
}

// Reusable generation-stamped scratch buffers avoid per-search Map/tuple GC.
let routeStamp = 0
let routeGStamp = new Uint32Array(0)
let routeGScore = new Float64Array(0)
let routeGScoreI = new Int32Array(0)
let routeParent = new Int32Array(0)
let heapF = new Float64Array(1024)
let heapH = new Float64Array(1024)
let heapFI = new Int32Array(1024)
let heapHI = new Int32Array(1024)
let heapT = new Int32Array(1024)
let heapK = new Float64Array(1024)
let routeBusy = false

const intStepCostCache = new WeakMap<Context['rules'], boolean>()
function hasIntegerStepCosts(ctx: Context): boolean {
  const cached = intStepCostCache.get(ctx.rules)
  if (cached !== undefined) return cached
  const { ticksPerStep, slopeTicks } = ctx.rules.movement
  let ok = Number.isInteger(ticksPerStep) && Number.isInteger(slopeTicks)
  if (ok) {
    const sc = ctx.terrainStepCost
    for (let i = 0; i < sc.length; i++) {
      if (!Number.isInteger(sc[i]!)) { ok = false; break }
    }
  }
  intStepCostCache.set(ctx.rules, ok)
  return ok
}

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
  return ctx.index.buildingAt[tile] === 0 && ctx.terrainStepCost[map.terrain[tile]!]! > 0 && ctx.objectBlocks[map.object[tile]!] === 0
}

const componentIdPool: Int32Array[] = []

function landPathCache(ctx: Context): NonNullable<Context['landPaths']> {
  const prev = ctx.landPaths
  if (prev?.navigation !== ctx.state.navigation) {
    if (prev?.components) {
      for (const entry of prev.components.values()) {
        if (componentIdPool.length < 8) componentIdPool.push(entry.ids)
      }
    }
    ctx.landPaths = { navigation: ctx.state.navigation, players: new Map(), failedMoves: new Map() }
  }
  return ctx.landPaths!
}

function componentTableFor(ctx: Context, territory: number, size: number) {
  const cache = landPathCache(ctx)
  let comps = cache.components
  if (!comps) {
    comps = new Map()
    cache.components = comps
  }
  let table = comps.get(territory)
  if (!table) {
    let ids: Int32Array | undefined
    while (componentIdPool.length > 0) {
      const candidate = componentIdPool.pop()!
      if (candidate.length === size) { candidate.fill(0); ids = candidate; break }
    }
    table = { ids: ids ?? new Int32Array(size), sets: [undefined], nextId: 0 }
    comps.set(territory, table)
  }
  return table
}

/**
 * Fast reachability check backed passively by any already-computed per-territory
 * connected component (zero unsolicited full-map BFS), falling back to A*.
 */
export function canReach(ctx: Context, from: number, to: number, territory = 0, adjacent = false): boolean {
  const map = ctx.state.map, { width, height } = map, size = width * height
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to < 0 || from >= size || to >= size) return false
  if (!adjacent) {
    if (from === to) return true
    if (!enterable(ctx, to, territory)) return false
    const comp = ctx.landPaths?.navigation === ctx.state.navigation ? ctx.landPaths.components?.get(territory) : undefined
    if (comp) {
      const cf = comp.ids[from]!
      if (cf !== 0) {
        if (comp.ids[to] !== cf) return false
        const compSet = comp.sets[cf]
        if (compSet && compSet.size <= ctx.rules.movement.searchLimit) return true
      }
    }
    return route(ctx, from, to, { territory }).ok
  }
  if (from === to && traversable(ctx, to)) return true
  const tx = to % width, ty = (to - tx) / width
  for (let d = 0; d < 6; d++) {
    const nx = tx + DX[d]!, ny = ty + DY[d]!
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
    if (ny * width + nx === from) return true
  }
  const comp = ctx.landPaths?.navigation === ctx.state.navigation ? ctx.landPaths.components?.get(territory) : undefined
  if (comp) {
    const cf = comp.ids[from]!
    if (cf !== 0) {
      let anyInComp = traversable(ctx, to) && (!territory || map.owner[to] === territory) && comp.ids[to] === cf
      if (!anyInComp) {
        for (let d = 0; d < 6; d++) {
          const nx = tx + DX[d]!, ny = ty + DY[d]!
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const n = ny * width + nx
          if (comp.ids[n] === cf) { anyInComp = true; break }
        }
      }
      if (!anyInComp) return false
      const compSet = comp.sets[cf]
      if (compSet && compSet.size <= ctx.rules.movement.searchLimit) return true
    }
  }
  return route(ctx, from, to, { territory, adjacent: true }).ok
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
  const limit = ctx.rules.movement.searchLimit
  return (from, to) => {
    if (from === to) return true
    const comp = cache.components?.get(owner)
    if (comp) {
      const cf = comp.ids[from]!
      if (cf !== 0) {
        if (comp.ids[to] !== cf) return false
        const compSet = comp.sets[cf]
        if (compSet && compSet.size <= limit) return true
      }
    }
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
  const cache = landPathCache(ctx), { failedMoves } = cache
  const w = within ?? 0
  let key: string | number
  const mapLen = ctx.state.map.owner.length
  if (mapLen <= 65536 && w >= 0 && w < 256 && territory >= 0 && territory < 32) {
    key = ((((territory << 1) | (adjacent ? 1 : 0)) << 8) | w) * 4294967296 + from * 65536 + goal
  }
  else {
    key = `${territory}:${adjacent ? 1 : 0}:${w}:${from}:${goal}`
  }
  if (failedMoves.size > 0) {
    const failed = failedMoves.get(key)
    if (failed) return failed
  }
  if (!adjacent && !w && from !== goal && from >= 0 && goal >= 0 && from < mapLen && goal < mapLen) {
    const comp = cache.components?.get(territory)
    if (comp) {
      const cf = comp.ids[from]!, cg = comp.ids[goal]!
      if (cf !== 0 && cg !== 0 && cf !== cg) {
        const fastFail = { ok: false as const, reason: 'unreachable' as const, expanded: 0 }
        if (failedMoves.size >= 4096) failedMoves.clear()
        failedMoves.set(key, fastFail)
        return fastFail
      }
    }
  }
  const result = route(ctx, from, goal, { territory, adjacent, within })
  if (!result.ok) {
    if (failedMoves.size >= 4096) failedMoves.clear()
    failedMoves.set(key, result)
  }
  return result
}

/** One bounded component pass through the router's ordinary traversable edges. */
export function reachableTiles(ctx: Context, from: number, options: Pick<RouteOptions, 'territory' | 'avoid' | 'allowed' | 'allowedMask' | 'surface'> = {}): ReadonlySet<number> {
  const map = ctx.state.map, { width, height } = map, size = width * height
  const allowed = options.allowed, allowedMask = options.allowedMask, avoid = options.avoid, surface = options.surface, territory = options.territory ?? 0
  if (!Number.isInteger(from) || from < 0 || from >= size || (allowedMask && allowedMask[from] !== 1) || (allowed && !allowed(from))) return EMPTY_TILE_SET
  const cacheable = !surface && !allowed && !allowedMask && !avoid
  let cacheKey = 0
  let fromIsEnterable = false
  let compTable: { ids: Int32Array, sets: (ReadonlySet<number> | undefined)[], nextId: number } | null = null
  if (cacheable) {
    fromIsEnterable = enterable(ctx, from, territory)
    if (fromIsEnterable) {
      compTable = componentTableFor(ctx, territory, size)
      const cid = compTable.ids[from]!
      if (cid !== 0) {
        const hit = compTable.sets[cid]
        if (hit) return hit
      }
    }
    else {
      const cache = landPathCache(ctx)
      cacheKey = territory * size + from
      const hit = cache.reachable?.get(cacheKey)
      if (hit) return hit
    }
  }
  const reuse = !reachBusy
  let queue: Int32Array
  if (reuse) {
    reachBusy = true
    if (reachQueue.length < size) reachQueue = new Int32Array(size)
    queue = reachQueue
  }
  else {
    queue = new Int32Array(size)
  }
  const mask = new Uint8Array(size)
  try {
    const ownerArr = map.owner, elevArr = map.elevation, terrainArr = map.terrain, objArr = map.object
    const bldArr = ctx.index.buildingAt, stepCosts = ctx.terrainStepCost, objBlocks = ctx.objectBlocks, maxClimb = ctx.rules.movement.maxClimb
    const wMinus1 = width - 1, hMinus1 = height - 1
    const pow2Shift = (width & wMinus1) === 0 ? (31 - Math.clz32(width)) : -1
    const pow2Mask = wMinus1
    const dirOff = dirOffsetsFor(width)
    let head = 0, tail = 0
    mask[from] = 1; queue[tail++] = from
    if (cacheable) {
      if (territory === 0) {
        while (head < tail) {
          const tile = queue[head++]!
          const ty = pow2Shift >= 0 ? tile >> pow2Shift : (tile / width) | 0
          const tx = pow2Shift >= 0 ? tile & pow2Mask : tile - ty * width
          const fromH = elevArr[tile]!
          if (tx > 0 && tx < wMinus1 && ty > 0 && ty < hMinus1) {
            for (let d = 0; d < 6; d++) {
              const next = tile + dirOff[d]!
              if (mask[next] === 1 || bldArr[next] !== 0 || stepCosts[terrainArr[next]!]! === 0 || objBlocks[objArr[next]!] !== 0) continue
              const diff = elevArr[next]! - fromH
              if (diff > maxClimb || diff < -maxClimb) continue
              mask[next] = 1; queue[tail++] = next
            }
          }
          else {
            for (let d = 0; d < 6; d++) {
              const nx = tx + DX[d]!, ny = ty + DY[d]!
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
              const next = ny * width + nx
              if (mask[next] === 1 || bldArr[next] !== 0 || stepCosts[terrainArr[next]!]! === 0 || objBlocks[objArr[next]!] !== 0) continue
              const diff = elevArr[next]! - fromH
              if (diff > maxClimb || diff < -maxClimb) continue
              mask[next] = 1; queue[tail++] = next
            }
          }
        }
      }
      else {
        while (head < tail) {
          const tile = queue[head++]!
          const ty = pow2Shift >= 0 ? tile >> pow2Shift : (tile / width) | 0
          const tx = pow2Shift >= 0 ? tile & pow2Mask : tile - ty * width
          const fromH = elevArr[tile]!
          if (tx > 0 && tx < wMinus1 && ty > 0 && ty < hMinus1) {
            for (let d = 0; d < 6; d++) {
              const next = tile + dirOff[d]!
              if (mask[next] === 1 || ownerArr[next] !== territory || bldArr[next] !== 0 || stepCosts[terrainArr[next]!]! === 0 || objBlocks[objArr[next]!] !== 0) continue
              const diff = elevArr[next]! - fromH
              if (diff > maxClimb || diff < -maxClimb) continue
              mask[next] = 1; queue[tail++] = next
            }
          }
          else {
            for (let d = 0; d < 6; d++) {
              const nx = tx + DX[d]!, ny = ty + DY[d]!
              if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
              const next = ny * width + nx
              if (mask[next] === 1 || ownerArr[next] !== territory || bldArr[next] !== 0 || stepCosts[terrainArr[next]!]! === 0 || objBlocks[objArr[next]!] !== 0) continue
              const diff = elevArr[next]! - fromH
              if (diff > maxClimb || diff < -maxClimb) continue
              mask[next] = 1; queue[tail++] = next
            }
          }
        }
      }
    }
    else if (surface?.raw && !avoid) {
      const raw = surface.raw
      const rVis = raw.visible, rExp = raw.explored, rMT = raw.memTerrain, rME = raw.memElevation, rMO = raw.memObject, rBld = raw.buildings
      while (head < tail) {
        const tile = queue[head++]!
        const ty = pow2Shift >= 0 ? tile >> pow2Shift : (tile / width) | 0
        const tx = pow2Shift >= 0 ? tile & pow2Mask : tile - ty * width
        const fromH = (rExp[tile] === 1 && rVis[tile] === 0) ? rME[tile]! : elevArr[tile]!
        const interior = tx > 0 && tx < wMinus1 && ty > 0 && ty < hMinus1
        for (let d = 0; d < 6; d++) {
          let next: number
          if (interior) {
            next = tile + dirOff[d]!
          }
          else {
            const nx = tx + DX[d]!, ny = ty + DY[d]!
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            next = ny * width + nx
          }
          if (mask[next] === 1) continue
          if (allowedMask && allowedMask[next] !== 1) continue
          if (allowed && !allowed(next)) continue
          if (territory && ownerArr[next] !== territory) continue
          if (rBld[next] !== 0) continue
          const useMem = rExp[next] === 1 && rVis[next] === 0
          const tCode = useMem ? rMT[next]! : terrainArr[next]!
          if (stepCosts[tCode]! === 0) continue
          const oCode = useMem ? rMO[next]! : objArr[next]!
          if (objBlocks[oCode]! !== 0) continue
          const nextH = useMem ? rME[next]! : elevArr[next]!
          const diff = nextH - fromH
          if (diff > maxClimb || diff < -maxClimb) continue
          mask[next] = 1; queue[tail++] = next
        }
      }
    }
    else {
      while (head < tail) {
        const tile = queue[head++]!
        const ty = (tile / width) | 0, tx = tile - ty * width
        const fromH = surface ? surface.height(tile) : elevArr[tile]!
        for (let d = 0; d < 6; d++) {
          const nx = tx + DX[d]!, ny = ty + DY[d]!
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
          const next = ny * width + nx
          if (mask[next] === 1) continue
          if (allowedMask && allowedMask[next] !== 1) continue
          if (allowed && !allowed(next)) continue
          if (avoid && avoid.has(next)) continue
          if (territory && ownerArr[next] !== territory) continue
          if (surface) {
            if (!traversable(ctx, next, surface)) continue
            if (Math.abs(surface.height(next) - fromH) > maxClimb) continue
          }
          else {
            if (bldArr[next] !== 0 || stepCosts[terrainArr[next]!]! === 0 || objBlocks[objArr[next]!] !== 0) continue
            const diff = elevArr[next]! - fromH
            if (diff > maxClimb || diff < -maxClimb) continue
          }
          mask[next] = 1; queue[tail++] = next
        }
      }
    }
    const result = new TileBitSet(mask, queue.slice(0, tail), tail)
    if (cacheable) {
      if (fromIsEnterable && compTable) {
        const cid = ++compTable.nextId
        const ids = compTable.ids
        for (let i = 0; i < tail; i++) ids[queue[i]!] = cid
        compTable.sets[cid] = result
      }
      else {
        const cache = landPathCache(ctx)
        const mapCache = cache.reachable ??= new Map()
        if (mapCache.size >= 64) mapCache.clear()
        mapCache.set(cacheKey, result)
      }
    }
    return result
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
  const allowed = options.allowed, allowedMask = options.allowedMask, avoid = options.avoid, surface = options.surface
  const destinationOwner = options.destinationOwner, within = options.within ?? 0
  if ((allowedMask && allowedMask[from] !== 1) || (allowed && !allowed(from))) return { ok: false, reason: 'unreachable', expanded: 0 }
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
      if ((!allowedMask || allowedMask[t] === 1) && (!allowed || allowed(t)) && (t === from || enterable(ctx, t, territory, -1, surface))) {
        if (adjCount === 0) adj0 = t
        else if (adjCount === 1) adj1 = t
        else if (adjCount === 2) adj2 = t
        else if (adjCount === 3) adj3 = t
        else if (adjCount === 4) adj4 = t
        else adj5 = t
        adjCount++
      }
    }
    if (traversable(ctx, goal, surface) && (!allowedMask || allowedMask[goal] === 1) && (!allowed || allowed(goal))) {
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
  if (destinationOwner) {
    if (map.owner[from] === destinationOwner) return { ok: true, path: [], cost: 0, expanded: 0 }
  }
  else if (adjCount < 0) {
    if (from === goal) return { ok: true, path: [], cost: 0, expanded: 0 }
  }
  else if (
    (adjCount > 0 && from === adj0)
    || (adjCount > 1 && from === adj1)
    || (adjCount > 2 && from === adj2)
    || (adjCount > 3 && from === adj3)
    || (adjCount > 4 && from === adj4)
    || (adjCount > 5 && from === adj5)
    || (adjCount > 6 && from === adj6)
  ) {
    return { ok: true, path: [], cost: 0, expanded: 0 }
  }

  const { maxClimb, ticksPerStep, slopeTicks } = ctx.rules.movement
  const ownerArr = map.owner, elevArr = map.elevation, terrainArr = map.terrain, objArr = map.object
  const bldArr = ctx.index.buildingAt, stepCosts = ctx.terrainStepCost, objBlocks = ctx.objectBlocks
  const wMinus1 = width - 1, hMinus1 = height - 1
  const pow2Shift = (width & wMinus1) === 0 ? (31 - Math.clz32(width)) : -1
  const pow2Mask = wMinus1
  const dirOff = dirOffsetsFor(width)
  const simpleMode = !surface && !allowed && !allowedMask && !avoid
  const fromY = pow2Shift >= 0 ? from >> pow2Shift : (from / width) | 0
  const fromX = pow2Shift >= 0 ? from & pow2Mask : from - fromY * width
  // Mathematically exact 1-step direct neighbor fast path: by the triangle inequality
  // on elevation climbs and positive step costs, any valid direct step to an adjacent
  // goal is strictly optimal and matches A*'s exact cost and expanded=1.
  if (simpleMode && !destinationOwner && !within && adjCount < 0 && limit >= 1) {
    const dx0 = targetX - fromX, dy0 = targetY - fromY
    if ((dx0 === 0 && (dy0 === -1 || dy0 === 1))
      || (dx0 === 1 && (dy0 === 0 || dy0 === 1))
      || (dx0 === -1 && (dy0 === 0 || dy0 === -1))) {
      if ((!territory || ownerArr[goal] === territory) && bldArr[goal] === 0 && objBlocks[objArr[goal]!] === 0) {
        const baseStep = stepCosts[terrainArr[goal]!]!
        if (baseStep > 0) {
          let climb = elevArr[goal]! - elevArr[from]!
          if (climb < 0) climb = -climb
          if (climb <= maxClimb) {
            return { ok: true, path: [goal], cost: baseStep + climb * slopeTicks, expanded: 1 }
          }
        }
      }
    }
  }

  const useIntFast = simpleMode && !destinationOwner && !within && adjCount < 0 && hasIntegerStepCosts(ctx)
  const usePackedFast = useIntFast && size <= 65536 && (width + height) * ticksPerStep < 32768
  const reuse = !routeBusy
  let gStamp: Uint32Array, gScore: Float64Array, gScoreI: Int32Array, parent: Int32Array, stamp: number
  let hF: Float64Array, hH: Float64Array, hFI: Int32Array, hHI: Int32Array, hT: Int32Array, hK: Float64Array
  if (reuse) {
    routeBusy = true
    if (routeGStamp.length < size) {
      routeGStamp = new Uint32Array(size); routeGScore = new Float64Array(size); routeGScoreI = new Int32Array(size); routeParent = new Int32Array(size); routeStamp = 0
    }
    if (++routeStamp === 0xffffffff) { routeGStamp.fill(0); routeStamp = 1 }
    gStamp = routeGStamp; gScore = routeGScore; gScoreI = routeGScoreI; parent = routeParent; stamp = routeStamp
    hF = heapF; hH = heapH; hFI = heapFI; hHI = heapHI; hT = heapT; hK = heapK
  }
  else {
    gStamp = new Uint32Array(size); gScore = useIntFast ? routeGScore : new Float64Array(size); gScoreI = useIntFast ? new Int32Array(size) : routeGScoreI; parent = new Int32Array(size); stamp = 1
    hF = useIntFast ? heapF : new Float64Array(1024); hH = useIntFast ? heapH : new Float64Array(1024); hFI = useIntFast && !usePackedFast ? new Int32Array(1024) : heapFI; hHI = useIntFast && !usePackedFast ? new Int32Array(1024) : heapHI; hT = usePackedFast ? heapT : new Int32Array(1024); hK = usePackedFast ? new Float64Array(1024) : heapK
  }

  try {
    gStamp[from] = stamp
    let h0 = 0
    if (!destinationOwner) {
      const dx0 = targetX - fromX, dy0 = targetY - fromY
      const d0 = (dx0 >= 0) === (dy0 >= 0)
        ? (dx0 < 0 ? (-dx0 > -dy0 ? -dx0 : -dy0) : (dx0 > dy0 ? dx0 : dy0))
        : (dx0 < 0 ? -dx0 : dx0) + (dy0 < 0 ? -dy0 : dy0)
      if (d0 > within) h0 = (d0 - within) * ticksPerStep
    }
    let heapSize = 1
    let expanded = 0

    // Ultra-fast single-key packed Float64 4-ary heap A* for maps <= 65,536 tiles with integer costs.
    // Packs (f, h, tile) into one exact 47-bit integer Float64: ((f * 32768 + h) * 65536 + tile),
    // reducing 3 array loads + 3 nested comparisons per heap child down to 1 load + 1 `<` comparison.
    if (usePackedFast) {
      const INV_65536 = 1 / 65536
      const INV_32768 = 1 / 32768
      gScoreI[from] = 0
      hK[0] = (h0 * 32768 + h0) * 65536 + from
      while (heapSize > 0) {
        const key: number = hK[0]!
        const last = --heapSize
        if (last > 0) {
          const lk = hK[last]!
          let i = 0
          for (;;) {
            const c0 = (i << 2) + 1
            if (c0 >= last) break
            let m = c0, mk = hK[c0]!
            if (c0 + 3 < last) {
              const k1 = hK[c0 + 1]!
              if (k1 < mk) { m = c0 + 1; mk = k1 }
              const k2 = hK[c0 + 2]!
              if (k2 < mk) { m = c0 + 2; mk = k2 }
              const k3 = hK[c0 + 3]!
              if (k3 < mk) { m = c0 + 3; mk = k3 }
            }
            else {
              for (let c = c0 + 1; c < last; c++) {
                const ck = hK[c]!
                if (ck < mk) { m = c; mk = ck }
              }
            }
            if (mk < lk) { hK[i] = mk; i = m }
            else break
          }
          hK[i] = lk
        }

        const fh = Math.floor(key * INV_65536)
        const tile: number = key - fh * 65536
        const f = Math.floor(fh * INV_32768)
        const h = fh - f * 32768
        const cost = gScoreI[tile]!
        if (f - h > cost) continue
        if (tile === goal) {
          const path: number[] = []
          for (let at = tile; at !== from; at = parent[at]!) path.push(at)
          return { ok: true, path: path.reverse(), cost, expanded }
        }
        if (++expanded > limit) return { ok: false, reason: 'search-limit', expanded }

        const ty = pow2Shift >= 0 ? tile >> pow2Shift : (tile / width) | 0
        const tx = pow2Shift >= 0 ? tile & pow2Mask : tile - ty * width
        const fromH = elevArr[tile]!
        const baseDx = targetX - tx, baseDy = targetY - ty
        if (tx > 0 && tx < wMinus1 && ty > 0 && ty < hMinus1) {
          if (territory === 0) {
            for (let d = 0; d < 6; d++) {
              const next = tile + dirOff[d]!
              if (bldArr[next] !== 0) continue
              const baseStep = stepCosts[terrainArr[next]!]!
              if (baseStep === 0 || objBlocks[objArr[next]!] !== 0) continue
              let climb = elevArr[next]! - fromH
              if (climb < 0) climb = -climb
              if (climb > maxClimb) continue
              const total = cost + baseStep + climb * slopeTicks
              if (gStamp[next] !== stamp || total < gScoreI[next]!) {
                gStamp[next] = stamp; gScoreI[next] = total; parent[next] = tile
                const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
                const dist = (dx >= 0) === (dy >= 0)
                  ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
                  : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
                const e = dist * ticksPerStep
                const nk = ((total + e) * 32768 + e) * 65536 + next
                if (heapSize === hK.length) {
                  const nkArr = new Float64Array(hK.length * 2)
                  nkArr.set(hK); hK = nkArr
                  if (reuse) heapK = nkArr
                }
                let hi = heapSize++
                while (hi > 0) {
                  const p = (hi - 1) >> 2
                  const pk = hK[p]!
                  if (nk < pk) { hK[hi] = pk; hi = p }
                  else break
                }
                hK[hi] = nk
              }
            }
          }
          else {
            for (let d = 0; d < 6; d++) {
              const next = tile + dirOff[d]!
              if (ownerArr[next] !== territory || bldArr[next] !== 0) continue
              const baseStep = stepCosts[terrainArr[next]!]!
              if (baseStep === 0 || objBlocks[objArr[next]!] !== 0) continue
              let climb = elevArr[next]! - fromH
              if (climb < 0) climb = -climb
              if (climb > maxClimb) continue
              const total = cost + baseStep + climb * slopeTicks
              if (gStamp[next] !== stamp || total < gScoreI[next]!) {
                gStamp[next] = stamp; gScoreI[next] = total; parent[next] = tile
                const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
                const dist = (dx >= 0) === (dy >= 0)
                  ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
                  : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
                const e = dist * ticksPerStep
                const nk = ((total + e) * 32768 + e) * 65536 + next
                if (heapSize === hK.length) {
                  const nkArr = new Float64Array(hK.length * 2)
                  nkArr.set(hK); hK = nkArr
                  if (reuse) heapK = nkArr
                }
                let hi = heapSize++
                while (hi > 0) {
                  const p = (hi - 1) >> 2
                  const pk = hK[p]!
                  if (nk < pk) { hK[hi] = pk; hi = p }
                  else break
                }
                hK[hi] = nk
              }
            }
          }
        }
        else {
          for (let d = 0; d < 6; d++) {
            const nx = tx + DX[d]!, ny = ty + DY[d]!
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            const next = ny * width + nx
            if (territory !== 0 && ownerArr[next] !== territory) continue
            if (bldArr[next] !== 0) continue
            const baseStep = stepCosts[terrainArr[next]!]!
            if (baseStep === 0 || objBlocks[objArr[next]!] !== 0) continue
            let climb = elevArr[next]! - fromH
            if (climb < 0) climb = -climb
            if (climb > maxClimb) continue
            const total = cost + baseStep + climb * slopeTicks
            if (gStamp[next] !== stamp || total < gScoreI[next]!) {
              gStamp[next] = stamp; gScoreI[next] = total; parent[next] = tile
              const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
              const dist = (dx >= 0) === (dy >= 0)
                ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
                : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
              const e = dist * ticksPerStep
              const nk = ((total + e) * 32768 + e) * 65536 + next
              if (heapSize === hK.length) {
                const nkArr = new Float64Array(hK.length * 2)
                nkArr.set(hK); hK = nkArr
                if (reuse) heapK = nkArr
              }
              let hi = heapSize++
              while (hi > 0) {
                const p = (hi - 1) >> 2
                const pk = hK[p]!
                if (nk < pk) { hK[hi] = pk; hi = p }
                else break
              }
              hK[hi] = nk
            }
          }
        }
      }
      return { ok: false, reason: 'unreachable', expanded }
    }

    // Fast specialized Int32 4-ary heap A* for larger maps (> 65,536 tiles) with integer costs.
    if (useIntFast) {
      gScoreI[from] = 0
      hFI[0] = h0; hHI[0] = h0; hT[0] = from
      while (heapSize > 0) {
        const f = hFI[0]!, h = hHI[0]!, tile: number = hT[0]!
        const last = --heapSize
        if (last > 0) {
          const lf = hFI[last]!, lh = hHI[last]!, lt = hT[last]!
          let i = 0
          for (;;) {
            const c0 = (i << 2) + 1
            if (c0 >= last) break
            let m = c0, mf = hFI[c0]!, mh = hHI[c0]!, mt = hT[c0]!
            if (c0 + 3 < last) {
              const f1 = hFI[c0 + 1]!, h1 = hHI[c0 + 1]!, t1 = hT[c0 + 1]!
              if (f1 < mf || (f1 === mf && (h1 < mh || (h1 === mh && t1 < mt)))) { m = c0 + 1; mf = f1; mh = h1; mt = t1 }
              const f2 = hFI[c0 + 2]!, h2 = hHI[c0 + 2]!, t2 = hT[c0 + 2]!
              if (f2 < mf || (f2 === mf && (h2 < mh || (h2 === mh && t2 < mt)))) { m = c0 + 2; mf = f2; mh = h2; mt = t2 }
              const f3 = hFI[c0 + 3]!, h3 = hHI[c0 + 3]!, t3 = hT[c0 + 3]!
              if (f3 < mf || (f3 === mf && (h3 < mh || (h3 === mh && t3 < mt)))) { m = c0 + 3; mf = f3; mh = h3; mt = t3 }
            }
            else {
              for (let c = c0 + 1; c < last; c++) {
                const cf = hFI[c]!, ch = hHI[c]!, ct = hT[c]!
                if (cf < mf || (cf === mf && (ch < mh || (ch === mh && ct < mt)))) { m = c; mf = cf; mh = ch; mt = ct }
              }
            }
            if (mf < lf || (mf === lf && (mh < lh || (mh === lh && mt < lt)))) {
              hFI[i] = mf; hHI[i] = mh; hT[i] = mt; i = m
            }
            else break
          }
          hFI[i] = lf; hHI[i] = lh; hT[i] = lt
        }

        const cost = gScoreI[tile]!
        if (f - h > cost) continue
        if (tile === goal) {
          const path: number[] = []
          for (let at = tile; at !== from; at = parent[at]!) path.push(at)
          return { ok: true, path: path.reverse(), cost, expanded }
        }
        if (++expanded > limit) return { ok: false, reason: 'search-limit', expanded }

        const ty = pow2Shift >= 0 ? tile >> pow2Shift : (tile / width) | 0
        const tx = pow2Shift >= 0 ? tile & pow2Mask : tile - ty * width
        const fromH = elevArr[tile]!
        const baseDx = targetX - tx, baseDy = targetY - ty
        if (tx > 0 && tx < wMinus1 && ty > 0 && ty < hMinus1) {
          if (territory === 0) {
            for (let d = 0; d < 6; d++) {
              const next = tile + dirOff[d]!
              if (bldArr[next] !== 0) continue
              const baseStep = stepCosts[terrainArr[next]!]!
              if (baseStep === 0 || objBlocks[objArr[next]!] !== 0) continue
              let climb = elevArr[next]! - fromH
              if (climb < 0) climb = -climb
              if (climb > maxClimb) continue
              const total = cost + baseStep + climb * slopeTicks
              if (gStamp[next] !== stamp || total < gScoreI[next]!) {
                gStamp[next] = stamp; gScoreI[next] = total; parent[next] = tile
                const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
                const dist = (dx >= 0) === (dy >= 0)
                  ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
                  : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
                const e = dist * ticksPerStep
                const nfVal = total + e
                if (heapSize === hT.length) {
                  const cap = hT.length * 2
                  const nf = new Int32Array(cap), nh = new Int32Array(cap), nt = new Int32Array(cap)
                  nf.set(hFI); nh.set(hHI); nt.set(hT)
                  hFI = nf; hHI = nh; hT = nt
                  if (reuse) { heapFI = nf; heapHI = nh; heapT = nt }
                }
                let hi = heapSize++
                while (hi > 0) {
                  const p = (hi - 1) >> 2
                  const pf = hFI[p]!, ph = hHI[p]!, pt = hT[p]!
                  if (nfVal < pf || (nfVal === pf && (e < ph || (e === ph && next < pt)))) {
                    hFI[hi] = pf; hHI[hi] = ph; hT[hi] = pt; hi = p
                  }
                  else break
                }
                hFI[hi] = nfVal; hHI[hi] = e; hT[hi] = next
              }
            }
          }
          else {
            for (let d = 0; d < 6; d++) {
              const next = tile + dirOff[d]!
              if (ownerArr[next] !== territory || bldArr[next] !== 0) continue
              const baseStep = stepCosts[terrainArr[next]!]!
              if (baseStep === 0 || objBlocks[objArr[next]!] !== 0) continue
              let climb = elevArr[next]! - fromH
              if (climb < 0) climb = -climb
              if (climb > maxClimb) continue
              const total = cost + baseStep + climb * slopeTicks
              if (gStamp[next] !== stamp || total < gScoreI[next]!) {
                gStamp[next] = stamp; gScoreI[next] = total; parent[next] = tile
                const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
                const dist = (dx >= 0) === (dy >= 0)
                  ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
                  : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
                const e = dist * ticksPerStep
                const nfVal = total + e
                if (heapSize === hT.length) {
                  const cap = hT.length * 2
                  const nf = new Int32Array(cap), nh = new Int32Array(cap), nt = new Int32Array(cap)
                  nf.set(hFI); nh.set(hHI); nt.set(hT)
                  hFI = nf; hHI = nh; hT = nt
                  if (reuse) { heapFI = nf; heapHI = nh; heapT = nt }
                }
                let hi = heapSize++
                while (hi > 0) {
                  const p = (hi - 1) >> 2
                  const pf = hFI[p]!, ph = hHI[p]!, pt = hT[p]!
                  if (nfVal < pf || (nfVal === pf && (e < ph || (e === ph && next < pt)))) {
                    hFI[hi] = pf; hHI[hi] = ph; hT[hi] = pt; hi = p
                  }
                  else break
                }
                hFI[hi] = nfVal; hHI[hi] = e; hT[hi] = next
              }
            }
          }
        }
        else {
          for (let d = 0; d < 6; d++) {
            const nx = tx + DX[d]!, ny = ty + DY[d]!
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            const next = ny * width + nx
            if (territory !== 0 && ownerArr[next] !== territory) continue
            if (bldArr[next] !== 0) continue
            const baseStep = stepCosts[terrainArr[next]!]!
            if (baseStep === 0 || objBlocks[objArr[next]!] !== 0) continue
            let climb = elevArr[next]! - fromH
            if (climb < 0) climb = -climb
            if (climb > maxClimb) continue
            const total = cost + baseStep + climb * slopeTicks
            if (gStamp[next] !== stamp || total < gScoreI[next]!) {
              gStamp[next] = stamp; gScoreI[next] = total; parent[next] = tile
              const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
              const dist = (dx >= 0) === (dy >= 0)
                ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
                : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
              const e = dist * ticksPerStep
              const nfVal = total + e
              if (heapSize === hT.length) {
                const cap = hT.length * 2
                const nf = new Int32Array(cap), nh = new Int32Array(cap), nt = new Int32Array(cap)
                nf.set(hFI); nh.set(hHI); nt.set(hT)
                hFI = nf; hHI = nh; hT = nt
                if (reuse) { heapFI = nf; heapHI = nh; heapT = nt }
              }
              let hi = heapSize++
              while (hi > 0) {
                const p = (hi - 1) >> 2
                const pf = hFI[p]!, ph = hHI[p]!, pt = hT[p]!
                if (nfVal < pf || (nfVal === pf && (e < ph || (e === ph && next < pt)))) {
                  hFI[hi] = pf; hHI[hi] = ph; hT[hi] = pt; hi = p
                }
                else break
              }
              hFI[hi] = nfVal; hHI[hi] = e; hT[hi] = next
            }
          }
        }
      }
      return { ok: false, reason: 'unreachable', expanded }
    }

    gScore[from] = 0
    hF[0] = h0; hH[0] = h0; hT[0] = from
    // Fallback Float64 fast path for fractional custom terrain step costs.
    if (simpleMode && !destinationOwner && !within && adjCount < 0) {
      while (heapSize > 0) {
        const f: number = hF[0]!, h: number = hH[0]!, tile: number = hT[0]!
        const last = --heapSize
        if (last > 0) {
          const lf = hF[last]!, lh = hH[last]!, lt = hT[last]!
          let i = 0
          for (;;) {
            const c0 = (i << 2) + 1
            if (c0 >= last) break
            let m = c0, mf = hF[c0]!, mh = hH[c0]!, mt = hT[c0]!
            if (c0 + 3 < last) {
              const f1 = hF[c0 + 1]!, h1 = hH[c0 + 1]!, t1 = hT[c0 + 1]!
              if (f1 < mf || (f1 === mf && (h1 < mh || (h1 === mh && t1 < mt)))) { m = c0 + 1; mf = f1; mh = h1; mt = t1 }
              const f2 = hF[c0 + 2]!, h2 = hH[c0 + 2]!, t2 = hT[c0 + 2]!
              if (f2 < mf || (f2 === mf && (h2 < mh || (h2 === mh && t2 < mt)))) { m = c0 + 2; mf = f2; mh = h2; mt = t2 }
              const f3 = hF[c0 + 3]!, h3 = hH[c0 + 3]!, t3 = hT[c0 + 3]!
              if (f3 < mf || (f3 === mf && (h3 < mh || (h3 === mh && t3 < mt)))) { m = c0 + 3; mf = f3; mh = h3; mt = t3 }
            }
            else {
              for (let c = c0 + 1; c < last; c++) {
                const cf = hF[c]!, ch = hH[c]!, ct = hT[c]!
                if (cf < mf || (cf === mf && (ch < mh || (ch === mh && ct < mt)))) { m = c; mf = cf; mh = ch; mt = ct }
              }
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
        if (tile === goal) {
          const path: number[] = []
          for (let at = tile; at !== from; at = parent[at]!) path.push(at)
          return { ok: true, path: path.reverse(), cost, expanded }
        }
        if (++expanded > limit) return { ok: false, reason: 'search-limit', expanded }

        const ty = pow2Shift >= 0 ? tile >> pow2Shift : (tile / width) | 0
        const tx = pow2Shift >= 0 ? tile & pow2Mask : tile - ty * width
        const fromH = elevArr[tile]!
        const interior = tx > 0 && tx < wMinus1 && ty > 0 && ty < hMinus1
        const baseDx = targetX - tx, baseDy = targetY - ty
        for (let d = 0; d < 6; d++) {
          let next: number
          if (interior) {
            next = tile + dirOff[d]!
          }
          else {
            const nx = tx + DX[d]!, ny = ty + DY[d]!
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            next = ny * width + nx
          }
          if (territory && ownerArr[next] !== territory) continue
          if (bldArr[next] !== 0) continue
          const baseStep = stepCosts[terrainArr[next]!]!
          if (baseStep === 0) continue
          if (objBlocks[objArr[next]!] !== 0) continue
          let climb = elevArr[next]! - fromH
          if (climb < 0) climb = -climb
          if (climb > maxClimb) continue
          const total = cost + baseStep + climb * slopeTicks
          if (gStamp[next] !== stamp || total < gScore[next]!) {
            gStamp[next] = stamp; gScore[next] = total; parent[next] = tile
            const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
            const dist = (dx >= 0) === (dy >= 0)
              ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
              : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
            const e = dist * ticksPerStep
            const nfVal = total + e
            if (heapSize === hT.length) {
              const cap = hT.length * 2
              const nf = new Float64Array(cap), nh = new Float64Array(cap), nt = new Int32Array(cap)
              nf.set(hF); nh.set(hH); nt.set(hT)
              hF = nf; hH = nh; hT = nt
              if (reuse) { heapF = nf; heapH = nh; heapT = nt }
            }
            let hi = heapSize++
            while (hi > 0) {
              const p = (hi - 1) >> 2
              const pf = hF[p]!, ph = hH[p]!, pt = hT[p]!
              if (nfVal < pf || (nfVal === pf && (e < ph || (e === ph && next < pt)))) {
                hF[hi] = pf; hH[hi] = ph; hT[hi] = pt; hi = p
              }
              else break
            }
            hF[hi] = nfVal; hH[hi] = e; hT[hi] = next
          }
        }
      }
      return { ok: false, reason: 'unreachable', expanded }
    }

    while (heapSize > 0) {
      const f: number = hF[0]!, h: number = hH[0]!, tile: number = hT[0]!
      const last = --heapSize
      if (last > 0) {
        const lf = hF[last]!, lh = hH[last]!, lt = hT[last]!
        let i = 0
        for (;;) {
          const c0 = (i << 2) + 1
          if (c0 >= last) break
          let m = c0, mf = hF[c0]!, mh = hH[c0]!, mt = hT[c0]!
          const cEnd = c0 + 4 < last ? c0 + 4 : last
          for (let c = c0 + 1; c < cEnd; c++) {
            const cf = hF[c]!, ch = hH[c]!, ct = hT[c]!
            if (cf < mf || (cf === mf && (ch < mh || (ch === mh && ct < mt)))) { m = c; mf = cf; mh = ch; mt = ct }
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
      const reached = destinationOwner
        ? ownerArr[tile] === destinationOwner
        : (adjCount < 0
            ? tile === goal
            : ((adjCount > 0 && tile === adj0)
              || (adjCount > 1 && tile === adj1)
              || (adjCount > 2 && tile === adj2)
              || (adjCount > 3 && tile === adj3)
              || (adjCount > 4 && tile === adj4)
              || (adjCount > 5 && tile === adj5)
              || (adjCount > 6 && tile === adj6)))
          || (within > 0 && h === 0)
      if (reached) {
        const path: number[] = []
        for (let at = tile; at !== from; at = parent[at]!) path.push(at)
        return { ok: true, path: path.reverse(), cost, expanded }
      }
      if (++expanded > limit) return { ok: false, reason: 'search-limit', expanded }

      const ty = pow2Shift >= 0 ? tile >> pow2Shift : (tile / width) | 0
      const tx = pow2Shift >= 0 ? tile & pow2Mask : tile - ty * width
      const rawSurf = surface?.raw
      const fromH = rawSurf
        ? ((rawSurf.explored[tile] === 1 && rawSurf.visible[tile] === 0) ? rawSurf.memElevation[tile]! : elevArr[tile]!)
        : (surface ? surface.height(tile) : elevArr[tile]!)
      if (simpleMode) {
        const interior = tx > 0 && tx < wMinus1 && ty > 0 && ty < hMinus1
        const baseDx = targetX - tx, baseDy = targetY - ty
        for (let d = 0; d < 6; d++) {
          let next: number
          if (interior) {
            next = tile + dirOff[d]!
          }
          else {
            const nx = tx + DX[d]!, ny = ty + DY[d]!
            if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
            next = ny * width + nx
          }
          if (territory && ownerArr[next] !== territory) continue
          if (bldArr[next] !== 0) continue
          const baseStep = stepCosts[terrainArr[next]!]!
          if (baseStep === 0) continue
          if (objBlocks[objArr[next]!] !== 0) continue
          let climb = elevArr[next]! - fromH
          if (climb < 0) climb = -climb
          if (climb > maxClimb) continue
          const total = cost + baseStep + climb * slopeTicks
          if (gStamp[next] !== stamp || total < gScore[next]!) {
            gStamp[next] = stamp; gScore[next] = total; parent[next] = tile
            let e = 0
            if (!destinationOwner) {
              const dx = baseDx - DX[d]!, dy = baseDy - DY[d]!
              const dist = (dx >= 0) === (dy >= 0)
                ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
                : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
              if (dist > within) e = (dist - within) * ticksPerStep
            }
            const nfVal = total + e
            if (heapSize === hT.length) {
              const cap = hT.length * 2
              const nf = new Float64Array(cap), nh = new Float64Array(cap), nt = new Int32Array(cap)
              nf.set(hF); nh.set(hH); nt.set(hT)
              hF = nf; hH = nh; hT = nt
              if (reuse) { heapF = nf; heapH = nh; heapT = nt }
            }
            let hi = heapSize++
            while (hi > 0) {
              const p = (hi - 1) >> 2
              const pf = hF[p]!, ph = hH[p]!, pt = hT[p]!
              if (nfVal < pf || (nfVal === pf && (e < ph || (e === ph && next < pt)))) {
                hF[hi] = pf; hH[hi] = ph; hT[hi] = pt; hi = p
              }
              else break
            }
            hF[hi] = nfVal; hH[hi] = e; hT[hi] = next
          }
        }
        continue
      }
      for (let d = 0; d < 6; d++) {
        const nx = tx + DX[d]!, ny = ty + DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (allowedMask && allowedMask[next] !== 1) continue
        if (allowed && !allowed(next)) continue
        if (avoid && avoid.has(next)) continue
        if (territory && ownerArr[next] !== territory) continue
        let step: number
        if (rawSurf) {
          if (rawSurf.buildings[next] !== 0) continue
          const useMem = rawSurf.explored[next] === 1 && rawSurf.visible[next] === 0
          const baseStep = stepCosts[useMem ? rawSurf.memTerrain[next]! : terrainArr[next]!]!
          if (baseStep === 0) continue
          if (objBlocks[useMem ? rawSurf.memObject[next]! : objArr[next]!]! !== 0) continue
          let climb = (useMem ? rawSurf.memElevation[next]! : elevArr[next]!) - fromH
          if (climb < 0) climb = -climb
          if (climb > maxClimb) continue
          step = baseStep + climb * slopeTicks
        }
        else if (surface) {
          if (!traversable(ctx, next, surface)) continue
          const climb = Math.abs(surface.height(next) - fromH)
          if (climb > maxClimb) continue
          step = ticksPerStep * surface.terrain(next).moveCost + climb * slopeTicks
        }
        else {
          if (bldArr[next] !== 0) continue
          const baseStep = stepCosts[terrainArr[next]!]!
          if (baseStep === 0) continue
          if (objBlocks[objArr[next]!] !== 0) continue
          let climb = elevArr[next]! - fromH
          if (climb < 0) climb = -climb
          if (climb > maxClimb) continue
          step = baseStep + climb * slopeTicks
        }
        const total = cost + step
        if (gStamp[next] !== stamp || total < gScore[next]!) {
          gStamp[next] = stamp; gScore[next] = total; parent[next] = tile
          let e = 0
          if (!destinationOwner) {
            const dx = targetX - nx, dy = targetY - ny
            const dist = (dx >= 0) === (dy >= 0)
              ? (dx < 0 ? (-dx > -dy ? -dx : -dy) : (dx > dy ? dx : dy))
              : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
            if (dist > within) e = (dist - within) * ticksPerStep
          }
          const nfVal = total + e
          if (heapSize === hT.length) {
            const cap = hT.length * 2
            const nf = new Float64Array(cap), nh = new Float64Array(cap), nt = new Int32Array(cap)
            nf.set(hF); nh.set(hH); nt.set(hT)
            hF = nf; hH = nh; hT = nt
            if (reuse) { heapF = nf; heapH = nh; heapT = nt }
          }
          let hi = heapSize++
          while (hi > 0) {
            const p = (hi - 1) >> 2
            const pf = hF[p]!, ph = hH[p]!, pt = hT[p]!
            if (nfVal < pf || (nfVal === pf && (e < ph || (e === ph && next < pt)))) {
              hF[hi] = pf; hH[hi] = ph; hT[hi] = pt; hi = p
            }
            else break
          }
          hF[hi] = nfVal; hH[hi] = e; hT[hi] = next
        }
      }
    }
    return { ok: false, reason: 'unreachable', expanded }
  }
  finally {
    if (reuse) routeBusy = false
  }
}
