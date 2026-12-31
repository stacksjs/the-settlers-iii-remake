import type { Context } from './context'
import type { BuildingRule, RulesProfile } from './rules'
import type { Building, Settler, Ship, Stack } from './state'
import { doorOf, emit, ledger, nextId, occupy, passable, pointAt, prune, record, ruleOf, specialBuildings, terrainAt, tileOf, transferGoods, vacate } from './context'
import { area, directionBetween, distance, inside } from './geometry'
import { hostile } from './diplomacy'
import { availableToLoad, dropCargo, dropToGround, slot } from './logistics'
import { reachableTiles, route } from './routing'
import { finish, finishers, freeTileNear, halt, start } from './settlers'
import { release } from './workforce'

const NO_ORDER = -1
/** How far from the water a cargo ship puts goods ashore. */
const LANDING_REACH = 3

const DIR_DX = [0, 1, 1, 0, -1, -1] as const
const DIR_DY = [-1, 0, 1, 1, 0, -1] as const

// Generation-stamped scratch buffers for water A* and openWater BFS.
let waterBufSize = 0
let waterGen = 0
let waterGStamp = new Uint32Array(0)
let waterClosedStamp = new Uint32Array(0)
let waterGScore = new Int32Array(0)
let waterCame = new Int32Array(0)
let waterHeapCap = 0
let waterHeapF = new Int32Array(0)
let waterHeapTile = new Int32Array(0)

let openBufSize = 0
let openGen = 0
let openSeenStamp = new Uint32Array(0)
let openQueue = new Int32Array(0)

// Reusable scratch containers for coastalWaterNear, tickShipyards, and tickNaval.
const coastCandScratch: number[] = []
const coastDistScratch: number[] = []
const coastOrderScratch: number[] = []
const coastKnownScratch = new Map<number, boolean>()
const yardsScratch: Building[] = []
const orderedShipsScratch: Ship[] = []

function ensureWaterBuf(size: number): number {
  if (waterBufSize < size) {
    waterBufSize = size
    waterGStamp = new Uint32Array(size)
    waterClosedStamp = new Uint32Array(size)
    waterGScore = new Int32Array(size)
    waterCame = new Int32Array(size)
    waterGen = 0
  }
  waterGen++
  if (waterGen === 0xFFFFFFFF) {
    waterGStamp.fill(0)
    waterClosedStamp.fill(0)
    waterGen = 1
  }
  return waterGen
}

function ensureOpenBuf(size: number): number {
  if (openBufSize < size) {
    openBufSize = size
    openSeenStamp = new Uint32Array(size)
    openQueue = new Int32Array(size)
    openGen = 0
  }
  openGen++
  if (openGen === 0xFFFFFFFF) {
    openSeenStamp.fill(0)
    openGen = 1
  }
  return openGen
}

function ensureWaterHeap(needed: number): void {
  if (waterHeapCap >= needed) return
  const nextCap = Math.max(256, waterHeapCap * 2, needed)
  const nextF = new Int32Array(nextCap)
  const nextT = new Int32Array(nextCap)
  if (waterHeapCap > 0) {
    nextF.set(waterHeapF)
    nextT.set(waterHeapTile)
  }
  waterHeapF = nextF
  waterHeapTile = nextT
  waterHeapCap = nextCap
}

function hexDist(ax: number, ay: number, bx: number, by: number): number {
  const dx = bx - ax, dy = by - ay
  return (dx >= 0) === (dy >= 0)
    ? (dx < 0 ? -dx : dx) > (dy < 0 ? -dy : dy) ? (dx < 0 ? -dx : dx) : (dy < 0 ? -dy : dy)
    : (dx < 0 ? -dx : dx) + (dy < 0 ? -dy : dy)
}

/** Navigable water tile: water terrain with no building or blocking object. */
export function waterPassable(ctx: Context, tile: number): boolean {
  const terrain = ctx.terrain[ctx.state.map.terrain[tile]!]!
  if (!terrain.water || ctx.index.buildingAt[tile] !== 0) return false
  const obj = ctx.state.map.object[tile]!
  return obj === 0 || !ctx.objects[obj - 1]!.blocks
}

const openWaterCache = new WeakMap<Context, { nav: number, least: number, mask: Uint8Array }>()

function isOpenWater(ctx: Context, tile: number, least: number): boolean {
  const map = ctx.state.map, { width, height, terrain: terrainLayer } = map, size = width * height
  let entry = openWaterCache.get(ctx)
  if (!entry || entry.nav !== ctx.state.navigation || entry.least !== least || entry.mask.length !== size) {
    entry = { nav: ctx.state.navigation, least, mask: new Uint8Array(size) }
    openWaterCache.set(ctx, entry)
  }
  const mask = entry.mask
  const cached = mask[tile]!
  if (cached !== 0) return cached === 2
  const terrainRules = ctx.terrain
  const gen = ensureOpenBuf(size)
  openSeenStamp[tile] = gen
  openQueue[0] = tile
  let qLen = 1
  for (let i = 0; i < qLen && qLen < least; i++) {
    const cur = openQueue[i]!
    const cx = cur % width, cy = (cur - cx) / width
    for (let d = 0; d < 6; d++) {
      const nx = cx + DIR_DX[d]!, ny = cy + DIR_DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const next = ny * width + nx
      if (openSeenStamp[next] === gen || !terrainRules[terrainLayer[next]!]!.water) continue
      const knownNext = mask[next]!
      if (knownNext === 2) {
        for (let k = 0; k < qLen; k++) mask[openQueue[k]!] = 2
        return true
      }
      if (knownNext === 1) continue
      openSeenStamp[next] = gen
      openQueue[qLen++] = next
    }
  }
  const mark = qLen >= least ? 2 : 1
  for (let k = 0; k < qLen; k++) mask[openQueue[k]!] = mark
  return mark === 2
}

/** Nearest navigable water tile within coastal reach of a point, or null if inland. */
export function coastalWaterNear(ctx: Context, origin: { x: number, y: number }, radius = 12): number | null {
  const map = ctx.state.map, { width, height } = map, cx = origin.x, cy = origin.y
  const least = ctx.rules.coastalWater ?? 0
  const checkTile = (t: number): boolean => waterPassable(ctx, t) && (!least || isOpenWater(ctx, t, least))
  if (cx >= 0 && cx < width && cy >= 0 && cy < height) {
    const center = cy * width + cx
    if (checkTile(center)) return center
  }
  // Ring-by-ring scan visits tiles in exact ascending (hexDist, tile) order and exits on first match.
  for (let d = 1; d <= radius; d++) {
    const yTop = cy - d
    if (yTop >= 0 && yTop < height) {
      const row = yTop * width
      const x0 = cx - d < 0 ? 0 : cx - d
      const x1 = cx >= width ? width - 1 : cx
      for (let x = x0; x <= x1; x++) if (checkTile(row + x)) return row + x
    }
    const yUpStart = cy - d + 1 < 0 ? 0 : cy - d + 1
    const yUpEnd = cy - 1 >= height ? height - 1 : cy - 1
    for (let y = yUpStart; y <= yUpEnd; y++) {
      const dy = y - cy, row = y * width
      const lx = cx - d, rx = cx + d + dy
      if (lx >= 0 && lx < width && checkTile(row + lx)) return row + lx
      if (rx >= 0 && rx < width && checkTile(row + rx)) return row + rx
    }
    if (cy >= 0 && cy < height) {
      const row = cy * width
      const lx = cx - d, rx = cx + d
      if (lx >= 0 && lx < width && checkTile(row + lx)) return row + lx
      if (rx >= 0 && rx < width && checkTile(row + rx)) return row + rx
    }
    const yLoStart = cy + 1 < 0 ? 0 : cy + 1
    const yLoEnd = cy + d - 1 >= height ? height - 1 : cy + d - 1
    for (let y = yLoStart; y <= yLoEnd; y++) {
      const dy = y - cy, row = y * width
      const lx = cx + dy - d, rx = cx + d
      if (lx >= 0 && lx < width && checkTile(row + lx)) return row + lx
      if (rx >= 0 && rx < width && checkTile(row + rx)) return row + rx
    }
    const yBot = cy + d
    if (yBot >= 0 && yBot < height) {
      const row = yBot * width
      const x0 = cx < 0 ? 0 : cx
      const x1 = cx + d >= width ? width - 1 : cx + d
      for (let x = x0; x <= x1; x++) if (checkTile(row + x)) return row + x
    }
  }
  return null
}

/** Nearest walkable shore tile adjacent to or near a water tile. */
export function shoreNear(ctx: Context, waterTile: number, radius = 3): number | null {
  const map = ctx.state.map, { width, height } = map
  const cx = waterTile % width, cy = (waterTile - cx) / width
  const y0 = Math.max(0, cy - radius), y1 = Math.min(height - 1, cy + radius)
  let best = -1, bestDist = 0x7FFFFFFF
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy
    const x0 = Math.max(0, cx + (dy >= 0 ? dy - radius : -radius))
    const x1 = Math.min(width - 1, cx + (dy >= 0 ? radius : radius + dy))
    const row = y * width
    for (let x = x0; x <= x1; x++) {
      const t = row + x
      if (!passable(ctx, t) || ctx.terrain[map.terrain[t]!]!.water || ctx.index.settlerAt[t] !== 0) continue
      const d = hexDist(x, y, cx, cy)
      if (d < bestDist || (d === bestDist && t < best)) { bestDist = d; best = t }
    }
  }
  return best >= 0 ? best : null
}

/** Bounded A* over connected navigable water tiles. */
export function waterRoute(ctx: Context, from: number, goal: number, stopWithin = 0, limit = 15_000): number[] | null {
  const map = ctx.state.map, { width, height, terrain: terrainLayer, object: objectLayer } = map
  const gx = goal % width, gy = (goal - gx) / width
  const fx = from % width, fy = (from - fx) / width
  const startDist = hexDist(fx, fy, gx, gy)
  if (startDist <= stopWithin && waterPassable(ctx, from)) return []
  if (stopWithin === 0 && !waterPassable(ctx, goal)) return null
  const gen = ensureWaterBuf(width * height)
  ensureWaterHeap(256)
  waterGStamp[from] = gen
  waterGScore[from] = 0
  let heapLen = 1
  waterHeapF[0] = startDist
  waterHeapTile[0] = from
  let expanded = 0
  const terrainRules = ctx.terrain, objectRules = ctx.objects, buildingAt = ctx.index.buildingAt
  while (heapLen > 0 && expanded < limit) {
    const cur: number = waterHeapTile[0]!
    heapLen--
    if (heapLen > 0) {
      const lastF = waterHeapF[heapLen]!, lastT = waterHeapTile[heapLen]!
      let i = 0
      for (;;) {
        const l = (i << 1) + 1, r = l + 1
        let s = i, sf = lastF
        if (l < heapLen && waterHeapF[l]! < sf) { s = l; sf = waterHeapF[l]! }
        if (r < heapLen && waterHeapF[r]! < sf) { s = r }
        if (s === i) break
        waterHeapF[i] = waterHeapF[s]!
        waterHeapTile[i] = waterHeapTile[s]!
        i = s
      }
      waterHeapF[i] = lastF
      waterHeapTile[i] = lastT
    }
    if (waterClosedStamp[cur] === gen) continue
    waterClosedStamp[cur] = gen
    expanded++
    const cx = cur % width, cy: number = (cur - cx) / width
    if (hexDist(cx, cy, gx, gy) <= stopWithin) {
      const path: number[] = []
      for (let t = cur; t !== from; t = waterCame[t]!) path.push(t)
      path.reverse()
      return path
    }
    const nextG = waterGScore[cur]! + 1
    for (let d = 0; d < 6; d++) {
      const nx = cx + DIR_DX[d]!, ny: number = cy + DIR_DY[d]!
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue
      const next = ny * width + nx
      if (waterClosedStamp[next] === gen) continue
      if (!terrainRules[terrainLayer[next]!]!.water || buildingAt[next] !== 0) continue
      const obj = objectLayer[next]!
      if (obj !== 0 && objectRules[obj - 1]!.blocks) continue
      if (waterGStamp[next] === gen && nextG >= waterGScore[next]!) continue
      waterGStamp[next] = gen
      waterGScore[next] = nextG
      waterCame[next] = cur
      const f = nextG + hexDist(nx, ny, gx, gy)
      if (heapLen >= waterHeapCap) ensureWaterHeap(heapLen + 1)
      let i = heapLen++
      while (i > 0) {
        const p = (i - 1) >> 1
        if (waterHeapF[p]! <= f) break
        waterHeapF[i] = waterHeapF[p]!
        waterHeapTile[i] = waterHeapTile[p]!
        i = p
      }
      waterHeapF[i] = f
      waterHeapTile[i] = next
    }
  }
  return null
}

/** Queues construction of a ferry or cargo ship at an active coastal shipyard. */
export function orderBuildShip(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const b = ctx.state.buildings.get(value.building as number)
  if (!b || b.owner !== player) return 'That building is not yours.'
  const rule = ruleOf(ctx, b)
  if (!rule.shipyard) return 'This building is not a shipyard.'
  if (b.phase !== 'active') return 'Wait until the shipyard is completed.'
  const kind = value.kind
  if (kind !== 'ferry' && kind !== 'cargo') return 'Ship kind must be ferry or cargo.'
  const queue = b.shipQueue ?? []
  if (queue.length >= 20) return 'Too many ships are queued.'
  b.shipQueue = [...queue, kind]
  return null
}

/** Cancels the most recently queued ship at an active shipyard. */
export function orderCancelShip(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const b = ctx.state.buildings.get(value.building as number)
  if (!b || b.owner !== player) return 'That building is not yours.'
  if (!ruleOf(ctx, b).shipyard) return 'This building is not a shipyard.'
  const queue = b.shipQueue
  if (!queue?.length) return 'No ships are queued at this shipyard.'
  if (queue.length === 1 && b.cycle > 0) return 'Work on the last ship has already started.'
  const next = queue.slice(0, -1)
  if (next.length) b.shipQueue = next
  else {
    delete b.shipQueue
    b.shortage = null
  }
  return null
}

/** Orders a ship to navigate across connected water to a water or coastal tile. */
export function orderMoveShip(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const ship = ctx.state.ships?.find(s => s.id === value.ship)
  if (!ship || ship.owner !== player) return 'Choose one of your ships.'
  const { x, y } = value
  if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(ctx.state.map, x as number, y as number)) return 'Choose a tile on the map.'
  const raw = tileOf(ctx, { x: x as number, y: y as number })
  const dest = waterPassable(ctx, raw) ? raw : coastalWaterNear(ctx, { x: x as number, y: y as number }, 3)
  if (dest === null) return 'Choose navigable water or a reachable coast.'
  const path = waterRoute(ctx, tileOf(ctx, ship), dest, 0)
  if (!path) return 'That water is not connected.'
  if (path.length) releaseBoardingParty(ctx, ship)
  ship.order = dest
  ship.path = path
  delete ship.route
  return null
}

const shipyardRuleCache = new WeakMap<RulesProfile, BuildingRule['shipyard'] | null>()
function shipyardRuleOf(rules: RulesProfile): BuildingRule['shipyard'] {
  let cached = shipyardRuleCache.get(rules)
  if (cached === undefined) {
    cached = rules.buildings.find(b => b.shipyard)?.shipyard ?? null
    shipyardRuleCache.set(rules, cached)
  }
  return cached ?? undefined
}

export function boardingParty(ctx: Context, ship: Ship): Settler[] {
  if (!ctx.rules.ferryCrews || ship.kind !== 'ferry') return []
  const party: Settler[] = []
  for (const s of ctx.state.settlers.values()) {
    if (s.owner === ship.owner && s.program?.kind === 'boarding' && s.program.ref === ship.id) party.push(s)
  }
  return party
}

function releaseBoardingParty(ctx: Context, ship: Ship): number {
  const party = boardingParty(ctx, ship)
  for (const s of party) finish(ctx, s, false, 'Boarding cancelled.')
  return party.length
}

export function orderCarrier(ctx: Context, player: number, value: Record<string, unknown>, cancel: boolean): string | null {
  if (!ctx.rules.ferryCrews) return 'These rules do not support calling carriers.'
  const ship = ctx.state.ships?.find(s => s.id === value.ship && s.owner === player && s.kind === 'ferry')
  if (!ship) return 'Choose one of your ferries.'
  if (cancel) return releaseBoardingParty(ctx, ship) ? null : 'No carriers are walking to this ferry.'
  if (ship.next >= 0 || ship.path.length) return 'Wait for the ferry to stop before boarding.'
  const capacity = shipyardRuleOf(ctx.rules)?.ferryCapacity ?? 15
  if (ship.passengers.length + boardingParty(ctx, ship).length >= capacity) return 'All seats are taken.'
  if (!area(ctx.state.map, ship, 6).some(tile => ctx.state.map.owner[tile] === player && passable(ctx, tile))) return 'Bring the ferry closer to your shore.'
  const available = [...ctx.state.settlers.values()].filter(s => s.owner === player && s.profession === 'carrier'
    && !s.program && !s.cargo && !s.inside && !s.aboard && !s.workplace && s.next < 0 && s.action === 'idle'
    && ctx.state.map.owner[tileOf(ctx, s)] === player)
    .sort((a, b) => distance(a, ship) - distance(b, ship) || a.id - b.id)
  // A failed search on a different island rules out its whole land component.
  const unreachable = new Set<number>()
  for (const s of available) {
    const from = tileOf(ctx, s)
    if (unreachable.has(from)) continue
    const path = route(ctx, from, tileOf(ctx, ship), { territory: player, within: 6 })
    if (!path.ok) {
      if (path.reason === 'unreachable') for (const tile of reachableTiles(ctx, from, { territory: player })) unreachable.add(tile)
      continue
    }
    start(ctx, s, 'boarding', ship.id, [{ op: 'go', tile: path.path.at(-1) ?? tileOf(ctx, s) }])
    return null
  }
  return 'No idle carrier can reach this ferry from your land.'
}

finishers.set('boarding', (ctx, s, program, ok) => {
  if (!ok || !ctx.rules.ferryCrews || s.profession !== 'carrier') return
  const error = orderEmbarkShip(ctx, s.owner, { ship: program.ref, settlers: [s.id] })
  if (error) s.diagnostic = error
})

/** Embarks settlers near a docked ferry aboard the vessel (conserving every person). */
export function orderEmbarkShip(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const ship = ctx.state.ships?.find(s => s.id === value.ship)
  if (!ship || ship.owner !== player) return 'Choose one of your ships.'
  if (ship.kind !== 'ferry') return 'Only ferries carry settlers.'
  if (ctx.rules.ferryCrews && (ship.next >= 0 || ship.path.length)) return 'Wait for the ferry to stop before boarding.'
  const shipyard = ctx.rules.buildings.find(b => b.shipyard)?.shipyard
  const cap = shipyard?.ferryCapacity ?? 15
  const ids = value.settlers
  if (!Array.isArray(ids) || !ids.length || ids.length > cap || new Set(ids).size !== ids.length) return `Choose between 1 and ${cap} settlers.`
  const candidates: Settler[] = []
  for (const id of ids) {
    const s = ctx.state.settlers.get(id as number)
    if (!s || s.owner !== player || s.inside || s.aboard || s.cargo) return 'All chosen settlers must be free on shore without cargo.'
    if (distance(s, ship) > 6) return 'Settlers must stand near the docked ferry to embark.'
    candidates.push(s)
  }
  const reserved = boardingParty(ctx, ship).filter(s => !ids.includes(s.id)).length
  if (ship.passengers.length + candidates.length + reserved > cap) return `This ferry holds at most ${cap} settlers.`
  for (const s of candidates) {
    // Boarding ends whatever he was doing the way any other interruption would: his job is cancelled with its
    // reservations, his workplace is freed, and a soldier's standing orders are dropped.
    release(ctx, s, 'embarked')
    if (s.soldier) {
      s.soldier.order = NO_ORDER
      s.soldier.attack = 0
      s.soldier.garrison = 0
      delete s.soldier.forced
      delete s.soldier.route
      delete s.soldier.patrol
    }
    if (s.thief) s.thief.steal = false
    if (ctx.rules.healerOrders && s.soldier) delete s.soldier.treatment
    delete s.cast
    if (s.holding) vacate(ctx, s, tileOf(ctx, s))
    halt(s)
    s.action = 'inside'
    s.aboard = ship.id
    s.x = ship.x; s.y = ship.y
    ship.passengers.push(s.id)
  }
  emit(ctx, { player, type: 'ship-embark', text: `${candidates.length} settlers embarked aboard ferry`, entity: ship.id, tile: tileOf(ctx, ship) })
  return null
}

/** Disembarks passengers from a docked ferry onto valid walkable shore tiles. */
export function orderDisembarkShip(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const ship = ctx.state.ships?.find(s => s.id === value.ship)
  if (!ship || ship.owner !== player) return 'Choose one of your ships.'
  if (ship.kind !== 'ferry') return 'Only ferries carry settlers.'
  if (!ship.passengers.length) return 'No settlers are aboard this ferry.'
  if (ctx.rules.ferryCrews) {
    if (ship.next >= 0 || ship.path.length) return 'Wait for the ferry to stop before landing.'
    if ((value.x !== undefined || value.y !== undefined) && (!Number.isInteger(value.x) || !Number.isInteger(value.y)
      || !inside(ctx.state.map, value.x as number, value.y as number))) return 'Choose a shore tile on the map.'
  }
  const anchor = value.x !== undefined && value.y !== undefined && Number.isInteger(value.x) && Number.isInteger(value.y) && inside(ctx.state.map, value.x as number, value.y as number)
    ? tileOf(ctx, { x: value.x as number, y: value.y as number })
    : shoreNear(ctx, tileOf(ctx, ship), 4)
  if (anchor === null || distance(ship, pointAt(ctx, anchor)) > 6 || terrainAt(ctx, anchor).water || !passable(ctx, anchor)) return 'Move the ferry beside a walkable shore before disembarking.'
  const remaining: number[] = []
  let landed = 0
  for (const sid of ship.passengers) {
    const s = ctx.state.settlers.get(sid)
    if (!s) continue
    const spot = freeTileNear(ctx, anchor, 0, 200)
    // The search spreads over water too, so a free tile only counts if it can be walked to from the landing place.
    if (spot === null || terrainAt(ctx, spot).water || (spot !== anchor && !route(ctx, anchor, spot, { territory: 0, limit: 600 }).ok)) { remaining.push(sid); continue }
    const p = pointAt(ctx, spot)
    s.x = p.x; s.y = p.y; s.action = 'idle'; delete s.aboard
    occupy(ctx, s, spot)
    landed++
  }
  ship.passengers = remaining
  if (!landed) return 'No open shore tiles are free to disembark.'
  emit(ctx, { player, type: 'ship-disembark', text: `${landed} settlers disembarked onto shore`, entity: ship.id, tile: anchor })
  return null
}

/**
 * Stop reserving dock supplies immediately. A loaded ship keeps its cargo
 * until it can put everything down at home. An empty order list distinguishes
 * recall from a normal return trip, including across a mid-voyage save.
 */
export function orderRecallCargo(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const ship = ctx.state.ships?.find(s => s.id === value.ship && s.owner === player)
  if (!ship || ship.kind !== 'cargo') return 'Choose one of your cargo ships.'
  if (value.recoverAt !== undefined) {
    if (ship.route || !ship.cargo.length) return 'Choose a loaded ship without a route.'
    const dock = ctx.state.buildings.get(value.recoverAt as number)
    if (!dock || dock.owner !== player || dock.phase !== 'active' || !ruleOf(ctx, dock).harbor) return 'Choose one of your active landing docks.'
    const goal = coastalWaterNear(ctx, dock, ruleOf(ctx, dock).coast ?? 8)
    if (goal === null || !waterRoute(ctx, tileOf(ctx, ship), goal, 1)) return 'This ship cannot reach that dock.'
    ship.route = { fromHarbor: dock.id, toHarbor: dock.id, orders: [], leg: 'to-origin' }
    if (ctx.rules.tradePartners) ship.route.recipient = player
    ship.order = NO_ORDER
    ship.path = []
    return null
  }
  if (!ship.route?.orders.length) return 'That ship has no active delivery orders.'
  if (value.fromHarbor !== undefined && value.fromHarbor !== ship.route.fromHarbor) return 'That ship has changed routes.'
  ship.path = []
  ship.order = NO_ORDER
  if (ship.cargo.length) {
    ship.route.leg = 'to-origin'
    ship.route.orders = []
  }
  else delete ship.route
  return null
}

/** Assigns a cargo ship to an inter-island harbor route (quantity or recurring -1). */
export function orderSeaRoute(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const ship = ctx.state.ships?.find(s => s.id === value.ship)
  if (!ship || ship.owner !== player) return 'Choose one of your ships.'
  if (ship.kind !== 'cargo') return 'Only cargo ships run harbor trade routes.'
  if (value.requireFree && (ship.route || ship.cargo.length)) return 'This cargo ship is already in use.'
  const from = ctx.state.buildings.get(value.fromHarbor as number)
  const landing = value.toHarbor === undefined && ctx.rules.seaLanding === 'own-shore'
  const to = landing ? undefined : ctx.state.buildings.get(value.toHarbor as number)
  if (!from || from.owner !== player || from.phase !== 'active' || !ruleOf(ctx, from).harbor) return 'Choose one of your active landing docks as origin.'
  let toTile: number | undefined
  if (landing) {
    // Without a dock at the far end the ship unloads on its owner's own shore, which is how a new island gets its first goods.
    const { x, y } = value
    if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(ctx.state.map, x as number, y as number)) return 'Choose a landing place on the map.'
    toTile = tileOf(ctx, { x: x as number, y: y as number })
    if (ctx.state.map.owner[toTile] !== player || terrainAt(ctx, toTile).water || !passable(ctx, toTile)) return 'Choose open land of your own to unload on.'
  }
  else {
    if (!to || to.phase !== 'active' || !ruleOf(ctx, to).harbor || to.id === from.id) return 'Choose another active landing dock as destination.'
    const destPlayer = ctx.state.players.find(p => p.id === to.owner)!
    if (to.owner !== player && destPlayer.controller !== 'human') return 'Trading with a computer opponent is not possible.'
    if (to.owner !== player && hostile(ctx.state, player, to.owner)) return 'You are at war with that harbor owner.'
  }
  if (ctx.rules.tradePartners && value.expectedRecipient !== undefined && value.expectedRecipient !== (to?.owner ?? player))
    return 'The recipient changed. Choose the destination again.'
  const rawOrders = value.orders
  if (!Array.isArray(rawOrders) || !rawOrders.length || rawOrders.length > 32) return 'Provide at least one cargo order.'
  const orders: { good: string, remaining: number }[] = []
  for (const item of rawOrders) {
    if (!item || typeof item !== 'object') return 'Malformed cargo order.'
    const good = (item as { good?: unknown }).good
    const amount = (item as { amount?: unknown }).amount
    if (typeof good !== 'string' || !ctx.rules.goods.includes(good)) return `Unknown cargo good ${String(good)}.`
    if (!Number.isInteger(amount) || ((amount as number) < 1 && amount !== -1) || (amount as number) > 10_000) return 'Order quantity must be positive or -1 for recurring.'
    orders.push({ good, remaining: amount as number })
  }
  const fromWater = coastalWaterNear(ctx, from, ruleOf(ctx, from).coast ?? 8)
  const toWater = toTile !== undefined ? coastalWaterNear(ctx, pointAt(ctx, toTile), LANDING_REACH) : coastalWaterNear(ctx, to!, ruleOf(ctx, to!).coast ?? 8)
  if (toTile !== undefined && toWater === null) return 'Choose a landing place on the shore.'
  if (fromWater === null || toWater === null || !waterRoute(ctx, fromWater, toWater, 0)) return toTile !== undefined ? 'That shore is not connected to the landing dock by water.' : 'Those harbors are not connected by water.'
  if (value.requireFree && !waterRoute(ctx, tileOf(ctx, ship), fromWater, 1)) return 'This ship cannot reach the loading dock.'
  ship.route = toTile !== undefined ? { fromHarbor: from.id, toHarbor: 0, toTile, orders, leg: 'load' } : { fromHarbor: from.id, toHarbor: to!.id, orders, leg: 'load' }
  if (ctx.rules.tradePartners) ship.route.recipient = to?.owner ?? player
  ship.order = NO_ORDER
  ship.path = []
  return null
}

/** Destroys a ship cleanly, recording passenger deaths and destroyed cargo in the ledger. */
export function sinkShip(ctx: Context, ship: Ship, reason = 'vessel sunk'): void {
  const list = ctx.state.ships
  if (!list) return
  const idx = list.findIndex(s => s.id === ship.id)
  if (idx < 0) return
  releaseBoardingParty(ctx, ship)
  list.splice(idx, 1)
  for (const sid of ship.passengers) {
    const s = ctx.state.settlers.get(sid)
    if (!s) continue
    if (s.cargo) dropCargo(ctx, s)
    ctx.state.settlers.delete(sid)
    ledger(ctx, s.owner).deaths++
  }
  for (const item of ship.cargo) record(ctx, item.owner, 'destroyed', item.good, 1)
  emit(ctx, { player: ship.owner, type: 'ship-sunk', text: `Your ${ship.kind} was lost (${reason})`, entity: ship.id, tile: tileOf(ctx, ship) })
}

export function orderSinkShip(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const ship = ctx.state.ships?.find(s => s.id === value.ship)
  if (!ship || ship.owner !== player) return 'Choose one of your ships.'
  sinkShip(ctx, ship, 'scuttled')
  return null
}

export function launchShip(ctx: Context, owner: number, kind: Ship['kind'], tile: number, health: number): Ship {
  const { x, y } = pointAt(ctx, tile)
  const ship: Ship = {
    id: nextId(ctx), owner, kind, x, y, dir: 3, health,
    next: -1, path: [], step: 0, stepTicks: 0, order: NO_ORDER, passengers: [], cargo: [],
  }
  ;(ctx.state.ships ??= []).push(ship)
  return ship
}

function tickShipyards(ctx: Context): void {
  const allYards = specialBuildings(ctx).shipyards
  if (!allYards.length) return
  yardsScratch.length = 0
  for (let i = 0; i < allYards.length; i++) {
    const b = allYards[i]!
    if (b.phase !== 'active' || b.suspended || !b.shipQueue?.length) continue
    yardsScratch.push(b)
  }
  if (!yardsScratch.length) return
  if (yardsScratch.length > 1) yardsScratch.sort((a, c) => a.id - c.id)
  for (let yi = 0; yi < yardsScratch.length; yi++) {
    const b = yardsScratch[yi]!
    const yard = ruleOf(ctx, b).shipyard!
    const queue = b.shipQueue!
    const nextKind = queue[0]!
    if (b.cycle > 0) {
      if (--b.cycle === 0) {
        const launch = coastalWaterNear(ctx, b, ruleOf(ctx, b).coast ?? 8)
        if (launch === null) { b.cycle = 20; b.shortage = 'no-water'; continue }
        const ship = launchShip(ctx, b.owner, nextKind, launch, yard.health)
        queue.shift()
        if (!queue.length) delete b.shipQueue
        b.shortage = null
        emit(ctx, { player: b.owner, type: 'ship-built', text: `A ${nextKind} was launched from the shipyard`, tile: launch, entity: ship.id })
      }
      continue
    }
    const need = nextKind === 'ferry' ? yard.ferryInputs : yard.cargoInputs
    const inputs = ruleOf(ctx, b).inputs
    let ready = true
    for (const g in need) {
      if (slot(ctx, b, 'input', g, inputs[g]!).amount < need[g]!) { ready = false; break }
    }
    if (!ready) { b.shortage = 'inputs'; continue }
    for (const g in need) {
      const n = need[g]!
      slot(ctx, b, 'input', g, inputs[g]!).amount -= n
      record(ctx, b.owner, 'consumed', g, n)
    }
    b.cycle = yard.buildWork
    b.shortage = null
  }
}

function moveShip(ctx: Context, ship: Ship, stepTicks: number): void {
  if (ship.next >= 0) {
    if (++ship.step < ship.stepTicks) return
    const p = pointAt(ctx, ship.next)
    ship.x = p.x; ship.y = p.y; ship.next = -1; ship.step = 0; ship.stepTicks = 0
    for (const sid of ship.passengers) {
      const s = ctx.state.settlers.get(sid)
      if (s) { s.x = p.x; s.y = p.y }
    }
  }
  if (!ship.path.length) return
  const from = tileOf(ctx, ship), next = ship.path[0]!
  if (next < 0 || next >= ctx.state.map.width * ctx.state.map.height || !waterPassable(ctx, next)) { ship.path = []; return }
  ship.path.shift()
  ship.next = next; ship.step = 0; ship.stepTicks = stepTicks
  ship.dir = directionBetween(pointAt(ctx, from), pointAt(ctx, next)) ?? ship.dir
}

function handleCargoRoute(ctx: Context, ship: Ship, capacity: number): void {
  const route = ship.route!
  const from = ctx.state.buildings.get(route.fromHarbor)
  const to = ctx.state.buildings.get(route.toHarbor)
  if (!from || from.owner !== ship.owner || from.phase !== 'active') {
    // Keep cargo aboard until the owner chooses a surviving dock for recovery.
    delete ship.route
    ship.path = []
    emit(ctx, { player: ship.owner, type: 'trade-interrupted', text: 'Sea route cancelled because the origin harbor is gone', entity: ship.id })
    return
  }
  const fromWater = coastalWaterNear(ctx, from, ruleOf(ctx, from).coast ?? 8)
  if (fromWater === null) { delete ship.route; return }

  if (route.leg === 'to-origin') {
    if (distance(ship, pointAt(ctx, fromWater)) <= 1) {
      // Return any undelivered cargo to origin harbor shore if destination became unavailable.
      if (ship.cargo.length) {
        while (ship.cargo.length) {
          const item = ship.cargo[0]!
          const left = dropToGround(ctx, item.owner, doorOf(ctx, from), item.good, 1)
          if (left > 0) break
          // Brought back undelivered, it counts toward its order again where the rules restore orders.
          const order = item.counted ? route.orders.find(o => o.good === item.good && o.remaining >= 0) : undefined
          if (order) order.remaining += 1
          ship.cargo.shift()
        }
      }
      if (!route.orders.length) {
        if (!ship.cargo.length) delete ship.route
        return
      }
      route.leg = 'load'
      return
    }
    if (!ship.path.length) {
      const p = waterRoute(ctx, tileOf(ctx, ship), fromWater, 1)
      if (p) ship.path = p
      else { delete ship.route; emit(ctx, { player: ship.owner, type: 'trade-interrupted', text: 'Cargo ship could not return to harbor', entity: ship.id }) }
    }
    return
  }

  const landing = route.toTile
  if (landing !== undefined ? ctx.state.map.owner[landing] !== ship.owner : (!to || to.phase !== 'active' || (route.recipient !== undefined && to.owner !== route.recipient) || (to.owner !== ship.owner && hostile(ctx.state, ship.owner, to.owner)))) {
    // Destination harbor demolished/captured or war broke out: return home safely with cargo intact!
    if (ship.cargo.length) {
      route.leg = 'to-origin'
      if (ctx.rules.tradePartners) route.orders = []
    }
    else delete ship.route
    ship.path = []
    emit(ctx, { player: ship.owner, type: 'trade-interrupted', text: 'Sea route interrupted; returning cargo safely', entity: ship.id })
    return
  }
  const toWater = landing !== undefined ? coastalWaterNear(ctx, pointAt(ctx, landing), LANDING_REACH) : coastalWaterNear(ctx, to!, ruleOf(ctx, to!).coast ?? 8)
  if (toWater === null) { route.leg = 'to-origin'; ship.path = []; return }

  if (route.leg === 'load') {
    if (distance(ship, pointAt(ctx, fromWater)) > 2) {
      if (!ship.path.length) ship.path = waterRoute(ctx, tileOf(ctx, ship), fromWater, 1) ?? []
      return
    }
    // Load physical unreserved goods near the origin harbor in priority order.
    const width = ctx.state.map.width, fx = from.x, fy = from.y
    const stock = (good: string): Stack | undefined => {
      let best: Stack | undefined, bestDist = Infinity
      for (const st of ctx.state.stacks.values()) {
        if (st.good !== good || availableToLoad(ctx, from, st) <= 0) continue
        const sx = st.tile % width, sy = (st.tile - sx) / width
        const d = hexDist(sx, sy, fx, fy)
        if (!best || d < bestDist || (d === bestDist && st.id < best.id)) { best = st; bestDist = d }
      }
      return best
    }
    while (ship.cargo.length < capacity) {
      let order: typeof route.orders[number] | undefined, stack: Stack | undefined
      if (ctx.rules.cargoLoading === 'any-open-order') {
        for (let oi = 0; oi < route.orders.length; oi++) {
          const o = route.orders[oi]!
          if (o.remaining !== -1 && o.remaining <= 0) continue
          const found = stock(o.good)
          if (found) { order = o; stack = found; break }
        }
      }
      else {
        for (let oi = 0; oi < route.orders.length; oi++) {
          const o = route.orders[oi]!
          if (o.remaining === -1 || o.remaining > 0) { order = o; break }
        }
        if (order) stack = stock(order.good)
      }
      if (!order || !stack) break
      stack.amount -= 1
      prune(ctx, stack)
      const counted = order.remaining > 0 && ctx.rules.tradeOrders === 'restore-undelivered'
      ship.cargo.push({ good: order.good, owner: ship.owner, ...(counted ? { counted: true as const } : {}) })
      if (order.remaining > 0) order.remaining -= 1
    }
    if (ship.cargo.length > 0) {
      const path = waterRoute(ctx, tileOf(ctx, ship), toWater, 1)
      if (path) { ship.path = path; route.leg = 'to-dest' }
    }
    return
  }

  if (route.leg === 'to-dest') {
    if (distance(ship, pointAt(ctx, toWater)) <= 1) { route.leg = 'unload'; ship.path = []; return }
    if (!ship.path.length) {
      const p = waterRoute(ctx, tileOf(ctx, ship), toWater, 1)
      if (p) ship.path = p
      else { route.leg = 'to-origin'; emit(ctx, { player: ship.owner, type: 'trade-interrupted', text: 'Destination harbor became unreachable', entity: ship.id }) }
    }
    return
  }

  if (route.leg === 'unload') {
    const destOwner = landing !== undefined ? ship.owner : to!.owner
    while (ship.cargo.length) {
      const item = ship.cargo[0]!
      const left = dropToGround(ctx, destOwner, landing !== undefined ? landing : doorOf(ctx, to!), item.good, 1)
      if (left > 0) break
      transferGoods(ctx, item.owner, destOwner, item.good, 1)
      ship.cargo.shift()
    }
    if (!ship.cargo.length) {
      const more = route.orders.some(o => o.remaining === -1 || o.remaining > 0)
      if (more) route.leg = 'to-origin'
      else delete ship.route
    }
  }
}

/** The naval pass for one tick: advance shipyards, vessel navigation, and harbor cargo routes. */
export function tickNaval(ctx: Context): void {
  tickShipyards(ctx)
  const list = ctx.state.ships
  if (!list?.length) return
  const yard = shipyardRuleOf(ctx.rules)
  const stepTicks = yard?.stepTicks ?? 10
  const capacity = yard?.cargoCapacity ?? 8
  let ordered: Ship[] = list
  if (list.length > 1) {
    orderedShipsScratch.length = list.length
    for (let i = 0; i < list.length; i++) orderedShipsScratch[i] = list[i]!
    orderedShipsScratch.sort((a, c) => a.id - c.id)
    ordered = orderedShipsScratch
  }
  for (let i = 0; i < ordered.length; i++) {
    const ship = ordered[i]!
    moveShip(ctx, ship, stepTicks)
    if (ship.next >= 0) continue
    if (ship.kind === 'cargo' && ship.route) { handleCargoRoute(ctx, ship, capacity); continue }
    if (ship.order >= 0) {
      if (tileOf(ctx, ship) === ship.order) { ship.order = NO_ORDER; ship.path = []; continue }
      if (!ship.path.length) {
        const path = waterRoute(ctx, tileOf(ctx, ship), ship.order, 0)
        if (path) ship.path = path
        else { ship.order = NO_ORDER; emit(ctx, { player: ship.owner, type: 'ship-blocked', text: 'Ship route became blocked', entity: ship.id }) }
      }
    }
  }
}
