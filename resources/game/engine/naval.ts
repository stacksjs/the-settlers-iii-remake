import type { Context } from './context'
import type { Settler, Ship } from './state'
import { doorOf, emit, ledger, nextId, objectAt, occupy, passable, pointAt, prune, record, ruleOf, terrainAt, tileOf, transferGoods, vacate } from './context'
import { area, directionBetween, distance, inside, neighbours, pointOf } from './geometry'
import { hostile } from './diplomacy'
import { availableToLoad, dropCargo, dropToGround, slot } from './logistics'
import { reachableTiles, route } from './routing'
import { finish, finishers, freeTileNear, halt, start } from './settlers'
import { release } from './workforce'

const NO_ORDER = -1
/** How far from the water a cargo ship puts goods ashore. */
const LANDING_REACH = 3

/** Navigable water tile: water terrain with no building or blocking object. */
export function waterPassable(ctx: Context, tile: number): boolean {
  return terrainAt(ctx, tile).water && ctx.index.buildingAt[tile] === 0 && !objectAt(ctx, tile)?.blocks
}

/** Nearest navigable water tile within coastal reach of a point, or null if inland. */
export function coastalWaterNear(ctx: Context, origin: { x: number, y: number }, radius = 12): number | null {
  const candidates = area(ctx.state.map, origin, radius)
    .filter(t => waterPassable(ctx, t))
    .sort((a, b) => distance(pointAt(ctx, a), origin) - distance(pointAt(ctx, b), origin) || a - b)
  const least = ctx.rules.coastalWater
  if (!least) return candidates[0] ?? null
  // A pond is not a coast: the water must be part of a body of at least the profile's size.
  const known = new Map<number, boolean>()
  return candidates.find(t => openWater(ctx, t, least, known)) ?? null
}

/** Whether at least `least` connected water tiles include this one. `known` carries answers between calls of one search. */
function openWater(ctx: Context, tile: number, least: number, known: Map<number, boolean>): boolean {
  const cached = known.get(tile)
  if (cached !== undefined) return cached
  const seen = new Set([tile]), queue = [tile]
  for (let i = 0; i < queue.length && queue.length < least; i++) {
    for (const next of neighbours(ctx.state.map, queue[i]!)) {
      if (seen.has(next) || !terrainAt(ctx, next).water) continue
      seen.add(next); queue.push(next)
      if (known.get(next)) { for (const t of queue) known.set(t, true); return true }
    }
  }
  const open = queue.length >= least
  for (const t of queue) known.set(t, open)
  return open
}

/** Nearest walkable shore tile adjacent to or near a water tile. */
export function shoreNear(ctx: Context, waterTile: number, radius = 3): number | null {
  const origin = pointAt(ctx, waterTile)
  const candidates = area(ctx.state.map, origin, radius)
    .filter(t => passable(ctx, t) && !terrainAt(ctx, t).water && ctx.index.settlerAt[t] === 0)
    .sort((a, b) => distance(pointAt(ctx, a), origin) - distance(pointAt(ctx, b), origin) || a - b)
  return candidates[0] ?? null
}

/** Bounded A* over connected navigable water tiles. */
export function waterRoute(ctx: Context, from: number, goal: number, stopWithin = 0, limit = 15_000): number[] | null {
  const map = ctx.state.map
  const goalPoint = pointOf(map, goal)
  if (distance(pointOf(map, from), goalPoint) <= stopWithin && waterPassable(ctx, from)) return []
  if (stopWithin === 0 && !waterPassable(ctx, goal)) return null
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
      if (closed.has(next) || !waterPassable(ctx, next)) continue
      const g = baseG + 1
      if (g < (gScore.get(next) ?? Infinity)) {
        gScore.set(next, g); came.set(next, cur)
        push([g + distance(pointOf(map, next), goalPoint), next])
      }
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

export function boardingParty(ctx: Context, ship: Ship): Settler[] {
  if (!ctx.rules.ferryCrews || ship.kind !== 'ferry') return []
  return [...ctx.state.settlers.values()].filter(s => s.owner === ship.owner && s.program?.kind === 'boarding' && s.program.ref === ship.id)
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
  const capacity = ctx.rules.buildings.find(b => b.shipyard)?.shipyard?.ferryCapacity ?? 15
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
    if (s.soldier) { s.soldier.order = NO_ORDER; s.soldier.attack = 0; s.soldier.garrison = 0; delete s.soldier.forced }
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
  for (const b of [...ctx.state.buildings.values()].sort((a, c) => a.id - c.id)) {
    const yard = ruleOf(ctx, b).shipyard
    if (!yard || b.phase !== 'active' || b.suspended || !b.shipQueue?.length) continue
    const nextKind = b.shipQueue[0]!
    if (b.cycle > 0) {
      if (--b.cycle === 0) {
        const launch = coastalWaterNear(ctx, b, ruleOf(ctx, b).coast ?? 8)
        if (launch === null) { b.cycle = 20; b.shortage = 'no-water'; continue }
        const ship = launchShip(ctx, b.owner, nextKind, launch, yard.health)
        b.shipQueue.shift()
        if (!b.shipQueue.length) delete b.shipQueue
        b.shortage = null
        emit(ctx, { player: b.owner, type: 'ship-built', text: `A ${nextKind} was launched from the shipyard`, tile: launch, entity: ship.id })
      }
      continue
    }
    const need = nextKind === 'ferry' ? yard.ferryInputs : yard.cargoInputs
    const ready = Object.entries(need).every(([g, n]) => slot(ctx, b, 'input', g, ruleOf(ctx, b).inputs[g]!).amount >= n)
    if (!ready) { b.shortage = 'inputs'; continue }
    for (const [g, n] of Object.entries(need)) {
      slot(ctx, b, 'input', g, ruleOf(ctx, b).inputs[g]!).amount -= n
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
  if (!waterPassable(ctx, next)) { ship.path = []; return }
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
    while (ship.cargo.length < capacity) {
      const stock = (good: string) => [...ctx.state.stacks.values()]
        .filter(st => st.good === good && availableToLoad(ctx, from, st) > 0)
        .sort((a, b) => distance(pointAt(ctx, a.tile), from) - distance(pointAt(ctx, b.tile), from) || a.id - b.id)[0]
      const open = route.orders.filter(o => o.remaining === -1 || o.remaining > 0)
      // Earlier profiles waited on the first open order, so a good that had run out held back every order behind it.
      const order = ctx.rules.cargoLoading === 'any-open-order' ? open.find(o => stock(o.good)) : open[0]
      if (!order) break
      const stack = stock(order.good)
      if (!stack) break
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
  const yard = ctx.rules.buildings.find(b => b.shipyard)?.shipyard
  const stepTicks = yard?.stepTicks ?? 10
  const capacity = yard?.cargoCapacity ?? 8
  for (const ship of [...list].sort((a, c) => a.id - c.id)) {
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
