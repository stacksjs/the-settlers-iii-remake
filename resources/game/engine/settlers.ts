import type { Context } from './context'
import type { Direction } from './geometry'
import type { Op, Program, Settler } from './state'
import { ledger, nextId, occupy, passable, pointAt, tileOf, vacate } from './context'
import { movementRoute, reachableTiles } from './routing'

export type Effect = (ctx: Context, s: Settler, args: Record<string, number | string>) => boolean
export type Finish = (ctx: Context, s: Settler, program: Program, ok: boolean, reason: string | null) => void
/** Effects and completion handlers are registered by systems, keyed by plain names so programs stay serializable. */
export const effects = new Map<string, Effect>()
export const finishers = new Map<string, Finish>()

const DIR_DX = [0, 1, 1, 0, -1, -1] as const
const DIR_DY = [-1, 0, 1, 1, 0, -1] as const
const EMPTY_ARGS: Record<string, number | string> = Object.freeze({})

let freeStamp = 0
let freeSeen = new Uint32Array(0)
let freeQueue = new Int32Array(400)
let freeBusy = false

function dirBetweenXY(fx: number, fy: number, tx: number, ty: number, fallback: Direction): Direction {
  const dx = tx - fx, dy = ty - fy
  if (dx === 0 && dy === -1) return 0
  if (dx === 1 && dy === 0) return 1
  if (dx === 1 && dy === 1) return 2
  if (dx === 0 && dy === 1) return 3
  if (dx === -1 && dy === 0) return 4
  if (dx === -1 && dy === -1) return 5
  return fallback
}

// Occupancy model (engineering decision, S3-027): settlers pass each other while
// walking, as crowds do on the original screen, but every resting settler holds
// a distinct tile. A settler that stops on a held tile steps to the nearest free
// one, so resting crowds never stack and placement can see who stands where.

/** Nearest free passable tile around a point, searched breadth-first for a stable result. */
export function freeTileNear(ctx: Context, tile: number, owner = 0, limit = 400, allowed?: ReadonlySet<number>): number | null {
  const map = ctx.state.map, { width, height, owner: ownerLayer, terrain: terrainLayer, object: objectLayer } = map
  const size = width * height
  const settlerAt = ctx.index.settlerAt, bldAt = ctx.index.buildingAt, terrains = ctx.terrain, objects = ctx.objects
  const reuse = !freeBusy
  let seen: Uint32Array, queue: Int32Array, stamp: number
  if (reuse) {
    freeBusy = true
    if (freeSeen.length < size) { freeSeen = new Uint32Array(size); freeStamp = 0 }
    if (freeQueue.length < limit) freeQueue = new Int32Array(limit)
    if (++freeStamp === 0xFFFFFFFF) { freeSeen.fill(0); freeStamp = 1 }
    seen = freeSeen; queue = freeQueue; stamp = freeStamp
  }
  else {
    seen = new Uint32Array(size); queue = new Int32Array(limit); stamp = 1
  }
  try {
    seen[tile] = stamp
    queue[0] = tile
    let tail = 1
    for (let i = 0; i < tail && i < limit; i++) {
      const at = queue[i]!
      if ((!allowed || allowed.has(at)) && settlerAt[at] === 0 && (!owner || ownerLayer[at] === owner || ownerLayer[at] === 0)
        && bldAt[at] === 0 && terrains[terrainLayer[at]!]!.walkable && !(objects[objectLayer[at]! - 1]?.blocks)) return at
      if (tail >= limit) continue
      const x = at % width, y = (at - x) / width
      for (let d = 0; d < 6; d++) {
        const nx = x + DIR_DX[d]!, ny = y + DIR_DY[d]!
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
        const next = ny * width + nx
        if (seen[next] !== stamp) {
          seen[next] = stamp
          queue[tail++] = next
          if (tail >= limit) break
        }
      }
    }
    return null
  }
  finally {
    if (reuse) freeBusy = false
  }
}

export function spawn(ctx: Context, owner: number, profession: string, near: number, reason: 'birth' | 'scenario'): Settler | null {
  // Specialists and soldiers are not bound to their territory, so they may arrive outside it.
  const tile = freeTileNear(ctx, near, ctx.profession.get(profession)?.specialist ? 0 : owner)
  if (tile === null) return null
  const p = pointAt(ctx, tile)
  const s: Settler = { id: nextId(ctx), owner, profession, tool: null, x: p.x, y: p.y, dir: 3, action: 'idle', next: -1, path: [], step: 0, stepTicks: 0, waited: 0, retries: 0, holding: false, cargo: null, program: null, workplace: 0, inside: 0, diagnostic: null }
  ctx.state.settlers.set(s.id, s)
  occupy(ctx, s, tile)
  if (reason === 'birth') ledger(ctx, owner).births++
  return s
}

export function changeProfession(ctx: Context, s: Settler, profession: string): void {
  if (s.profession === profession) return
  delete s.plot
  s.profession = profession
  ledger(ctx, s.owner).transitions++
}

// Systems share one call shape; starting a program needs no context today.
// eslint-disable-next-line pickier/no-unused-vars
export function start(ctx: Context, s: Settler, kind: string, ref: number, steps: Op[]): void {
  if (s.plot && kind !== 'claim-site' && kind !== 'settle') delete s.plot
  s.program = { kind, ref, steps, pc: 0 }
  s.path = []; s.waited = 0; s.retries = 0; s.diagnostic = null
  if (s.action === 'working') s.action = 'idle'
}

/** Stops a settler where it stands: a step in progress is abandoned and it stays on the tile it was leaving. */
export function halt(s: Settler): void {
  s.next = -1; s.step = 0; s.stepTicks = 0
  s.action = s.inside ? 'inside' : 'idle'
}

/** Ends the active program and hands the outcome to the registered owner. */
export function finish(ctx: Context, s: Settler, ok: boolean, reason: string | null): void {
  const program = s.program
  if (!program) return
  s.program = null; s.path = []; s.waited = 0; s.retries = 0
  if (s.action === 'working' || s.action === 'waiting') s.action = 'idle'
  if (!ok) s.diagnostic = reason
  finishers.get(program.kind)?.(ctx, s, program, ok, reason)
}

const civilian = (ctx: Context, s: Settler): boolean => !ctx.professionRecord[s.profession]?.specialist

function castingRange(ctx: Context, s: Settler): number | undefined {
  if (ctx.rules.priestOrders && s.program?.kind === 'pilgrimage') return ctx.rules.religion?.castDistance
}

function plan(ctx: Context, s: Settler, op: Extract<Op, { op: 'go' }>): boolean {
  const result = movementRoute(ctx, tileOf(ctx, s), op.tile, civilian(ctx, s) ? s.owner : 0, !!op.adjacent, castingRange(ctx, s))
  if (!result.ok) { finish(ctx, s, false, result.reason); return false }
  s.path = result.path
  return true
}

function arrived(ctx: Context, s: Settler, op: Extract<Op, { op: 'go' }>): boolean {
  const width = ctx.state.map.width
  const here = s.y * width + s.x
  if (here === op.tile) return true
  const range = castingRange(ctx, s)
  if (!range && !op.adjacent) return false
  const ox = op.tile % width, oy = (op.tile - ox) / width
  const dx = ox - s.x, dy = oy - s.y
  const dist = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
  if (range && dist <= range) return true
  return !!op.adjacent && dist === 1
}

let lastWidth = 0
let lastWidthPow2 = false
let lastWidthMask = 0
let lastWidthShift = 0

/** Advances one settler by one tick: movement first, then its program, then resting placement. */
export function tickSettler(ctx: Context, s: Settler): void {
  if (s.aboard) return
  if (s.effects) {
    const tick = ctx.state.tick
    for (let i = 0; i < s.effects.length; i++) {
      const e = s.effects[i]!
      if (e.kind === 'frozen' && e.until > tick) return
    }
  }
  if (s.action === 'walking') {
    if (++s.step < s.stepTicks) return
    const width = ctx.state.map.width, next = s.next
    if (width !== lastWidth) {
      lastWidth = width
      lastWidthPow2 = (width & (width - 1)) === 0
      lastWidthMask = width - 1
      lastWidthShift = lastWidthPow2 ? 31 - Math.clz32(width) : 0
    }
    if (lastWidthPow2) {
      s.x = next & lastWidthMask; s.y = next >> lastWidthShift
    }
    else {
      const ny = (next / width) | 0
      s.x = next - ny * width; s.y = ny
    }
    s.action = 'idle'; s.next = -1; s.step = 0; s.stepTicks = 0
  }
  if (s.program !== null) runProgram(ctx, s)
  // Resolve the raid on this tile before resting placement moves a thief
  // away from a pile occupied by another settler.
  if (ctx.rules.thiefOrders && s.thief?.steal) return
  if (!s.holding && !s.program && !s.inside && s.action === 'idle') rest(ctx, s)
}

function rest(ctx: Context, s: Settler): void {
  const map = ctx.state.map, { width, height, owner: ownerLayer, elevation: elevLayer, terrain: terrainLayer, object: objectLayer } = map
  const tile = s.y * width + s.x, holder = ctx.index.settlerAt[tile]!
  if (holder === s.id) return
  if (holder === 0 && passable(ctx, tile)) { occupy(ctx, s, tile); return }
  const owner = civilian(ctx, s) ? s.owner : 0
  let free: number | null = null
  if (ctx.rules.restingRouting === 'reachable') {
    const maxClimb = ctx.rules.movement.maxClimb, fromH = elevLayer[tile]!
    const settlerAt = ctx.index.settlerAt, bldAt = ctx.index.buildingAt, stepCosts = ctx.terrainStepCost, objBlocks = ctx.objectBlocks
    let fallback = true
    for (let d = 0; d < 6; d++) {
      const nx = s.x + DIR_DX[d]!, ny = s.y + DIR_DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const next = ny * width + nx
      if (settlerAt[next] !== 0) continue
      if (owner && ownerLayer[next] !== owner) continue
      if (bldAt[next] !== 0 || stepCosts[terrainLayer[next]!]! === 0 || objBlocks[objectLayer[next]!] !== 0) continue
      let diff = elevLayer[next]! - fromH
      if (diff < 0) diff = -diff
      if (diff <= maxClimb) { free = next; fallback = false; break }
    }
    if (fallback) {
      const allowed = reachableTiles(ctx, tile, { territory: owner })
      free = freeTileNear(ctx, tile, owner, 400, allowed)
    }
  }
  else {
    free = freeTileNear(ctx, tile, owner)
  }
  if (free !== null) start(ctx, s, 'settle', 0, [{ op: 'go', tile: free }])
}

function runProgram(ctx: Context, s: Settler): void {
  // Several instantaneous operations may complete in one tick; bound them so a malformed program cannot spin.
  for (let budget = 0; budget < 8 && s.program; budget++) {
    // Check each operation because equipping can replace its program with site
    // work. Paused sites retain elapsed work and already-due effects alike.
    if (ctx.rules.constructionSuspension === 'pause-program' && s.program.kind === 'site' && ctx.state.buildings.get(s.program.ref)?.suspended) return
    const op = s.program.steps[s.program.pc]
    if (!op) { finish(ctx, s, true, null); return }
    if (op.op === 'go') {
      if (s.inside) { finish(ctx, s, false, 'inside'); return }
      if (arrived(ctx, s, op)) { s.path = []; s.program.pc++; continue }
      if (!s.path.length && !plan(ctx, s, op)) return
      walk(ctx, s, op)
      return
    }
    if (op.op === 'work') {
      if (s.action !== 'working') { s.action = 'working'; s.step = 0; if (!s.inside) occupy(ctx, s, tileOf(ctx, s)) }
      if (++s.step < op.ticks) return
      s.action = s.inside ? 'inside' : 'idle'; s.step = 0; s.program.pc++
      return
    }
    if (op.op === 'do') {
      const effect = effects.get(op.effect)
      if (!effect) { finish(ctx, s, false, `unknown effect ${op.effect}`); return }
      const program = s.program
      if (!effect(ctx, s, op.args ?? EMPTY_ARGS)) { if (s.program === program) finish(ctx, s, false, `${op.effect} failed`); return }
      // An effect may replace the program (an equipped carrier continues to its new duty).
      if (s.program === program) s.program.pc++
      continue
    }
    if (op.op === 'enter') {
      if (!ctx.state.buildings.has(op.building)) { finish(ctx, s, false, 'building missing'); return }
      if (!s.inside) vacate(ctx, s, tileOf(ctx, s))
      s.inside = op.building; s.action = 'inside'; s.program.pc++
      continue
    }
    if (op.op === 'leave') {
      if (s.inside) { s.inside = 0; s.action = 'idle' }
      s.program.pc++
      continue
    }
  }
}

function walk(ctx: Context, s: Settler, op: Extract<Op, { op: 'go' }>): void {
  const map = ctx.state.map, width = map.width
  const from = s.y * width + s.x, next = s.path[0]!
  const territory = civilian(ctx, s) ? s.owner : 0
  let cost = Infinity
  if ((!territory || map.owner[next] === territory) && ctx.index.buildingAt[next] === 0 && ctx.objectBlocks[map.object[next]!] === 0) {
    const baseStep = ctx.terrainStepCost[map.terrain[next]!]!
    if (baseStep > 0) {
      let climb = map.elevation[next]! - map.elevation[from]!
      if (climb < 0) climb = -climb
      const { maxClimb, slopeTicks } = ctx.rules.movement
      if (climb <= maxClimb) cost = baseStep + climb * slopeTicks
    }
  }
  if (cost === Infinity) {
    // The world changed under a cached path: plan again from here rather than walking through it.
    s.path = []
    if (plan(ctx, s, op) && s.path.length) walk(ctx, s, op)
    return
  }
  vacate(ctx, s, from)
  s.path.shift()
  s.next = next; s.action = 'walking'; s.step = 0
  // Thieves carrying loot are slow (manual: Moving and Using Thieves); worn carrier trails speed travel by 20%.
  let ticks = cost * (s.thief && s.cargo ? ctx.rules.thieves?.slowdown ?? 1 : 1)
  if (ctx.state.trails) {
    const wear = ctx.state.trails[next]!
    if (wear >= 6) ticks = Math.max(1, Math.round(ticks * 0.8))
    if (s.cargo && wear < 255) ctx.state.trails[next] = wear + 1
  }
  s.stepTicks = ticks
  const nx = next % width, ny = (next - nx) / width
  s.dir = dirBetweenXY(s.x, s.y, nx, ny, s.dir)
}
