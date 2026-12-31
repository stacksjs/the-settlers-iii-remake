import type { Context } from './context'
import type { Building, Donkey, Stack, TradeRoute } from './state'
import { doorOf, emit, nextId, passable, pointAt, prune, record, ruleOf, specialBuildings, tileOf, transferGoods } from './context'
import { directionBetween, distance, inside } from './geometry'
import { hostile } from './diplomacy'
import { availableToLoad, dropToGround, slot } from './logistics'
import { route, stepCost } from './routing'
import { freeTileNear } from './settlers'

/** Configures a marketplace's single overland trade route (manual: one route per marketplace). */
export function orderTradeRoute(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const b = ctx.state.buildings.get(value.building as number)
  if (!b || b.owner !== player) return 'That building is not yours.'
  const rule = ruleOf(ctx, b)
  if (!rule.marketplace) return 'This building is not a marketplace.'
  if (b.phase !== 'active') return 'Wait until the marketplace is completed.'
  if (value.cancel === true) { delete b.tradeRoute; return null }
  if (typeof value.paused === 'boolean' && b.tradeRoute && value.orders === undefined) {
    if (!value.paused && b.tradeRoute.targetBuilding) {
      const target = ctx.state.buildings.get(b.tradeRoute.targetBuilding)
      if (!target || target.phase !== 'active' || hostile(ctx.state, player, target.owner)) return 'The destination market is no longer available.'
    }
    if (!value.paused && b.tradeRoute.recipient !== undefined) {
      const recipient = destinationOwner(ctx, b, b.tradeRoute)
      if (b.tradeRoute.recipient !== recipient || !canReceive(ctx, player, recipient))
        return 'The recipient changed or cannot trade. Set a new destination.'
    }
    b.tradeRoute.paused = value.paused
    return null
  }
  if (value.requireFree && (b.tradeRoute?.orders.some(o => o.remaining !== 0) || ctx.state.donkeys?.some(d => d.marketplace === b.id && d.cargo))) return 'This marketplace is already shipping goods.'

  let target: number
  let targetBuilding: number | undefined
  if (value.targetBuilding !== undefined) {
    const dest = ctx.state.buildings.get(value.targetBuilding as number)
    if (!dest || dest.phase !== 'active' || !ruleOf(ctx, dest).marketplace || dest.id === b.id) return 'Choose another active marketplace.'
    const destPlayer = ctx.state.players[dest.owner - 1]!
    if (dest.owner !== player && destPlayer.controller !== 'human') return 'Trading with a computer opponent is not possible.'
    if (dest.owner !== player && hostile(ctx.state, player, dest.owner)) return 'You are at war with that player.'
    target = doorOf(ctx, dest)
    targetBuilding = dest.id
  }
  else {
    const { x, y } = value
    if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(ctx.state.map, x as number, y as number)) return 'Choose a target tile on the map.'
    target = tileOf(ctx, { x: x as number, y: y as number })
  }

  let waypoints: number[] | undefined
  if (value.waypoints !== undefined) {
    if (!Array.isArray(value.waypoints) || value.waypoints.length > 8) return 'Provide up to 8 waypoints.'
    waypoints = []
    for (const wp of value.waypoints) {
      if (!wp || typeof wp !== 'object') return 'Malformed waypoint.'
      const { x, y } = wp as { x?: unknown, y?: unknown }
      if (!Number.isInteger(x) || !Number.isInteger(y) || !inside(ctx.state.map, x as number, y as number)) return 'Waypoint is outside the map.'
      waypoints.push(tileOf(ctx, { x: x as number, y: y as number }))
    }
  }

  const rawOrders = value.orders
  if (!Array.isArray(rawOrders) || !rawOrders.length || rawOrders.length > 32) return 'Provide at least one trade order.'
  const orders: { good: string, remaining: number }[] = []
  for (const item of rawOrders) {
    if (!item || typeof item !== 'object') return 'Malformed trade order.'
    const good = (item as { good?: unknown }).good
    const amount = (item as { amount?: unknown }).amount
    if (typeof good !== 'string' || !ctx.rules.goods.includes(good)) return `Unknown trade good ${String(good)}.`
    if (!Number.isInteger(amount) || ((amount as number) < 1 && amount !== -1) || (amount as number) > 10_000) return 'Order quantity must be positive or -1 for recurring.'
    orders.push({ good, remaining: amount as number })
  }

  const nextRoute: TradeRoute = { target, orders, ...(targetBuilding ? { targetBuilding } : {}), ...(waypoints?.length ? { waypoints } : {}) }
  if (ctx.rules.tradePartners) {
    // On unexplored ground the sender can only plan a drop of their own stock.
    const known = targetBuilding || ctx.state.players[player - 1]!.explored[target]
    const recipient = known ? destinationOwner(ctx, b, nextRoute) : player
    if (value.expectedRecipient !== undefined && value.expectedRecipient !== recipient) return 'The recipient changed. Mark the destination again.'
    if (!canReceive(ctx, player, recipient)) return 'Choose your own land, neutral ground or a human trading partner.'
    nextRoute.recipient = recipient
  }

  // Goods on the way were counted against the route this one replaces.
  for (const d of ctx.state.donkeys ?? []) if (d.marketplace === b.id) delete d.counted
  b.tradeRoute = nextRoute
  return null
}

/**
 * A carried good left the donkey without reaching its destination. Where the rules restore orders, a good
 * that was counted against a quantity order when it was loaded counts toward that order again.
 */
function undelivered(ctx: Context, d: Donkey, good: string): void {
  if (!d.counted) return
  delete d.counted
  const order = ctx.state.buildings.get(d.marketplace)?.tradeRoute?.orders.find(o => o.good === good && o.remaining >= 0)
  if (order) order.remaining += 1
}

const openOrders = (b: Building): boolean => !!b.tradeRoute && !b.tradeRoute.paused && b.tradeRoute.orders.some(o => o.remaining === -1 || o.remaining > 0)

/**
 * Where donkeys follow open orders, an unladen donkey whose marketplace has nothing for it moves to the own
 * marketplace with open orders that has the fewest donkeys, so one finished route does not idle the herd.
 */
function marketWithWork(ctx: Context, d: Donkey): Building | undefined {
  const donkeys = ctx.state.donkeys!
  let best: Building | undefined, bestHerd = Infinity
  for (const b of ctx.state.buildings.values()) {
    if (b.id === d.marketplace || b.owner !== d.owner || b.phase !== 'active' || b.suspended || !openOrders(b)) continue
    let herd = 0
    for (let i = 0; i < donkeys.length; i++) {
      const o = donkeys[i]!
      if (o.owner === d.owner && o.marketplace === b.id) herd++
    }
    if (!best || herd < bestHerd || (herd === bestHerd && (b.order < best.order || (b.order === best.order && b.id < best.id)))) {
      best = b; bestHerd = herd
    }
  }
  return best
}

function redispatch(ctx: Context, d: Donkey): boolean {
  if (ctx.rules.donkeyDispatch !== 'open-orders' || d.cargo) return false
  const next = marketWithWork(ctx, d)
  if (!next) return false
  d.marketplace = next.id; d.leg = 'to-load'; d.path = []; delete d.waypointIndex
  return true
}

/** Kills or cancels a donkey cleanly, dropping any carried physical good onto the ground with preserved ownership. */
export function removeDonkey(ctx: Context, donkey: Donkey, reason = 'donkey lost'): void {
  const list = ctx.state.donkeys
  if (!list) return
  const idx = list.findIndex(d => d.id === donkey.id)
  if (idx < 0) return
  list.splice(idx, 1)
  if (donkey.cargo) {
    const owner = donkey.cargoOwner ?? donkey.owner
    const left = dropToGround(ctx, owner, tileOf(ctx, donkey), donkey.cargo, 1)
    if (left > 0) record(ctx, owner, 'destroyed', donkey.cargo, left)
    undelivered(ctx, donkey, donkey.cargo)
  }
  emit(ctx, { player: donkey.owner, type: 'donkey-lost', text: `A transport donkey was lost (${reason})`, entity: donkey.id, tile: tileOf(ctx, donkey) })
}

export function orderCancelDonkey(ctx: Context, player: number, value: Record<string, unknown>): string | null {
  const d = ctx.state.donkeys?.find(x => x.id === value.donkey)
  if (!d || d.owner !== player) return 'Choose one of your donkeys.'
  removeDonkey(ctx, d, 'dismissed')
  return null
}

/** Breeds physical donkeys at active donkey farms from delivered grain and water. */
function tickDonkeyFarms(ctx: Context): void {
  const allFarms = specialBuildings(ctx).donkeyFarms
  if (!allFarms.length) return
  let farms: Building[] | null = null
  for (let i = 0; i < allFarms.length; i++) {
    const b = allFarms[i]!
    if (b.phase !== 'active' || b.suspended) continue
    if (!farms) farms = [b]
    else farms.push(b)
  }
  if (!farms) return
  if (farms.length > 1) farms.sort((a, c) => a.id - c.id)
  for (const b of farms) {
    const bRule = ruleOf(ctx, b)
    const breed = bRule.donkeyBreed!
    if (bRule.worker && (!b.worker || ctx.state.settlers.get(b.worker)?.inside !== b.id)) continue
    let ownDonkeys = 0
    const donkeys = ctx.state.donkeys
    if (donkeys) {
      for (let i = 0; i < donkeys.length; i++) if (donkeys[i]!.owner === b.owner) ownDonkeys++
    }
    if (ownDonkeys >= 50) { b.shortage = 'output-full'; continue }
    if (b.cycle > 0) {
      if (--b.cycle === 0) {
        const spot = freeTileNear(ctx, doorOf(ctx, b), b.owner)
        if (spot === null) { b.cycle = 20; b.shortage = 'no-space'; continue }
        const p = pointAt(ctx, spot)
        const donkey: Donkey = {
          id: nextId(ctx), owner: b.owner, x: p.x, y: p.y, dir: 3, health: 80,
          next: -1, path: [], step: 0, stepTicks: 0, cargo: null, marketplace: 0, leg: 'idle',
        }
        ;(ctx.state.donkeys ??= []).push(donkey)
        b.shortage = null
        emit(ctx, { player: b.owner, type: 'donkey-bred', text: 'A transport donkey was bred at the donkey farm', tile: spot, entity: donkey.id })
      }
      continue
    }
    const inputs = ruleOf(ctx, b).inputs
    let ready = true
    for (const g in breed.inputs) {
      if (slot(ctx, b, 'input', g, inputs[g]!).amount < breed.inputs[g]!) { ready = false; break }
    }
    if (!ready) { b.shortage = 'inputs'; continue }
    for (const g in breed.inputs) {
      const n = breed.inputs[g]!
      slot(ctx, b, 'input', g, inputs[g]!).amount -= n
      record(ctx, b.owner, 'consumed', g, n)
    }
    b.cycle = breed.work
    b.shortage = null
  }
}

function moveDonkey(ctx: Context, d: Donkey): void {
  if (d.next >= 0) {
    if (++d.step < d.stepTicks) return
    const p = pointAt(ctx, d.next)
    d.x = p.x; d.y = p.y; d.next = -1; d.step = 0; d.stepTicks = 0
  }
  if (!d.path.length) return
  const width = ctx.state.map.width, size = width * ctx.state.map.height
  const from = d.y * width + d.x, next = d.path[0]!
  if (next < 0 || next >= size) { d.path = []; return }
  // Donkeys walk across open land outside borders (territory: 0).
  const nx = next % width, ny = (next - nx) / width
  const dx = nx - d.x, dy = ny - d.y
  const adj = ((dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)) === 1
  if (adj) {
    if (!passable(ctx, next) || !Number.isFinite(stepCost(ctx, from, next))) { d.path = []; return }
  }
  else {
    const check = route(ctx, from, next, { territory: 0, limit: 16 })
    if (!check.ok || check.path[0] !== next) { d.path = []; return }
  }
  d.path.shift()
  d.next = next; d.step = 0
  d.stepTicks = Math.max(4, ctx.rules.movement.ticksPerStep - 1)
  d.dir = directionBetween(pointAt(ctx, from), pointAt(ctx, next)) ?? d.dir
}

function findMarketplaceFor(ctx: Context, owner: number): Building | undefined {
  let best: Building | undefined
  for (const b of ctx.state.buildings.values()) {
    if (b.owner !== owner || b.phase !== 'active' || b.suspended || !openOrders(b)) continue
    if (!best || b.order < best.order || (b.order === best.order && b.id < best.id)) best = b
  }
  return best
}

function bestLoadStack(ctx: Context, market: Building, good: string): Stack | undefined {
  const width = ctx.state.map.width, mx = market.x, my = market.y
  let best: Stack | undefined, bestDist = Infinity
  for (const st of ctx.state.stacks.values()) {
    if (st.good !== good || availableToLoad(ctx, market, st) <= 0) continue
    const sx = st.tile % width, sy = (st.tile - sx) / width
    const dx = mx - sx, dy = my - sy
    const d = (dx >= 0) === (dy >= 0) ? Math.max(Math.abs(dx), Math.abs(dy)) : Math.abs(dx) + Math.abs(dy)
    if (!best || d < bestDist || (d === bestDist && st.id < best.id)) { best = st; bestDist = d }
  }
  return best
}

function canReceive(ctx: Context, from: number, to: number): boolean {
  return from === to || (ctx.state.players[to - 1]?.controller === 'human' && !hostile(ctx.state, from, to))
}

function destinationOwner(ctx: Context, market: Building, r: TradeRoute): number {
  if (r.targetBuilding) {
    const dest = ctx.state.buildings.get(r.targetBuilding)
    if (dest && dest.phase === 'active') return dest.owner
  }
  return ctx.state.map.owner[r.target] || market.owner
}

/** The overland trade pass for one tick: breed donkeys and run marketplace caravans with recovery. */
export function tickTrade(ctx: Context): void {
  tickDonkeyFarms(ctx)
  const list = ctx.state.donkeys
  if (!list?.length) return
  for (const d of [...list].sort((a, c) => a.id - c.id)) {
    moveDonkey(ctx, d)
    if (d.next >= 0) continue

    const market = d.marketplace ? ctx.state.buildings.get(d.marketplace) : undefined
    if (!market || market.owner !== d.owner || market.phase !== 'active') {
      // Home marketplace demolished or captured: drop carried cargo safely with preserved owner (R4).
      if (d.cargo) {
        const owner = d.cargoOwner ?? d.owner
        const left = dropToGround(ctx, owner, tileOf(ctx, d), d.cargo, 1)
        if (left === 0) { d.cargo = null; delete d.cargoOwner; delete d.counted }
      }
      d.marketplace = 0; d.leg = 'idle'; d.path = []; delete d.waypointIndex
      const replacement = ctx.rules.donkeyDispatch === 'open-orders' ? marketWithWork(ctx, d) : findMarketplaceFor(ctx, d.owner)
      if (replacement) {
        d.marketplace = replacement.id
        d.leg = d.cargo ? 'to-home' : 'to-load'
      }
      continue
    }

    const r = market.tradeRoute
    if (!r || r.paused) {
      if (d.cargo && d.leg !== 'to-home') { d.leg = 'to-home'; d.path = []; delete d.waypointIndex }
      if (!d.cargo) { if (!redispatch(ctx, d)) { d.leg = 'idle'; d.path = [] } continue }
    }

    if (d.leg === 'idle') {
      if (ctx.state.tick % Math.max(1, ctx.rules.logistics.assignmentInterval) !== 0) continue
      if (r && !r.paused && r.orders.some(o => o.remaining === -1 || o.remaining > 0)) d.leg = 'to-load'
      else redispatch(ctx, d)
      continue
    }

    if (d.leg === 'to-load') {
      const door = doorOf(ctx, market)
      if (distance(d, pointAt(ctx, door)) > 3) {
        if (!d.path.length) {
          const found = route(ctx, tileOf(ctx, d), door, { territory: 0, adjacent: true, limit: 12_000 })
          if (found.ok) d.path = found.path
          else { d.leg = 'idle'; emit(ctx, { player: d.owner, type: 'trade-blocked', text: 'Donkey could not reach its marketplace', entity: d.id }) }
        }
        continue
      }
      // Pick up highest-priority open order from available stacks near marketplace.
      if (!r || r.paused) { d.leg = 'idle'; continue }
      let loaded = false
      for (const order of r.orders) {
        if (order.remaining === 0) continue
        const stack = bestLoadStack(ctx, market, order.good)
        if (!stack) continue
        stack.amount -= 1
        prune(ctx, stack)
        d.cargo = order.good
        d.cargoOwner = d.owner
        delete d.counted
        if (order.remaining > 0) { order.remaining -= 1; if (ctx.rules.tradeOrders === 'restore-undelivered') d.counted = true }
        d.leg = 'to-dest'
        d.waypointIndex = 0
        d.path = []
        loaded = true
        break
      }
      if (!loaded) d.leg = 'idle'
      continue
    }

    if (d.leg === 'to-dest') {
      if (r?.recipient !== undefined && !r.paused) {
        const dest = r.targetBuilding && ctx.state.buildings.get(r.targetBuilding)
        const known = r.targetBuilding || ctx.state.players[d.owner - 1]!.explored[r.target] || distance(d, pointAt(ctx, r.target)) <= 1
        if ((r.targetBuilding && !dest) || (known && (destinationOwner(ctx, market, r) !== r.recipient || !canReceive(ctx, d.owner, r.recipient)))) {
          r.paused = true
          emit(ctx, { player: d.owner, type: 'trade-interrupted', text: 'The recipient changed. Route paused and cargo recalled.', entity: market.id, tile: r.target })
        }
      }
      // Check if human target became hostile or vanished mid-trip!
      if (!r || r.paused || (r.targetBuilding && (!ctx.state.buildings.has(r.targetBuilding) || hostile(ctx.state, d.owner, ctx.state.buildings.get(r.targetBuilding)!.owner)))) {
        d.leg = 'to-home'; d.path = []; delete d.waypointIndex
        continue
      }
      const waypoints = r.waypoints ?? []
      const wpIdx = d.waypointIndex ?? 0
      const goal = wpIdx < waypoints.length ? waypoints[wpIdx]! : r.target
      if (distance(d, pointAt(ctx, goal)) <= 1) {
        if (wpIdx < waypoints.length) { d.waypointIndex = wpIdx + 1; d.path = []; continue }
        // Unload at destination!
        const recipient = destinationOwner(ctx, market, r)
        if (recipient !== d.owner && hostile(ctx.state, d.owner, recipient)) {
          // Land was captured by an enemy while in transit — return cargo safely home!
          d.leg = 'to-home'; d.path = []; delete d.waypointIndex
          emit(ctx, { player: d.owner, type: 'trade-interrupted', text: 'Destination land became hostile; donkey returning with cargo', entity: d.id })
          continue
        }
        if (d.cargo) {
          const cargoOwner = d.cargoOwner ?? d.owner
          const left = dropToGround(ctx, recipient, r.target, d.cargo, 1)
          if (left === 0) {
            transferGoods(ctx, cargoOwner, recipient, d.cargo, 1)
            d.cargo = null
            delete d.cargoOwner
            delete d.counted
          }
        }
        d.leg = 'to-home'; d.path = []; delete d.waypointIndex
        continue
      }
      if (!d.path.length) {
        const found = route(ctx, tileOf(ctx, d), goal, { territory: 0, adjacent: true, limit: 15_000 })
        if (found.ok) d.path = found.path
        else if (wpIdx < waypoints.length) {
          // Blocked waypoint: skip blocked waypoint and attempt direct route to target, or return safely home!
          const fallback = route(ctx, tileOf(ctx, d), r.target, { territory: 0, adjacent: true, limit: 15_000 })
          if (fallback.ok) { d.waypointIndex = waypoints.length; d.path = fallback.path }
          else { d.leg = 'to-home'; delete d.waypointIndex; emit(ctx, { player: d.owner, type: 'trade-blocked', text: 'Trade route blocked; donkey returning home with cargo', entity: d.id }) }
        }
        else {
          d.leg = 'to-home'; delete d.waypointIndex
          emit(ctx, { player: d.owner, type: 'trade-blocked', text: 'Trade destination blocked; donkey returning home with cargo', entity: d.id })
        }
      }
      continue
    }

    if (d.leg === 'to-home') {
      const door = doorOf(ctx, market)
      if (distance(d, pointAt(ctx, door)) <= 2) {
        // Return any carried goods safely to owner at home marketplace.
        if (d.cargo) {
          const owner = d.cargoOwner ?? d.owner
          const left = dropToGround(ctx, owner, door, d.cargo, 1)
          if (left === 0) { undelivered(ctx, d, d.cargo); d.cargo = null; delete d.cargoOwner }
        }
        d.leg = r && !r.paused && r.orders.some(o => o.remaining === -1 || o.remaining > 0) ? 'to-load' : 'idle'
        d.path = []
        continue
      }
      if (!d.path.length) {
        const found = route(ctx, tileOf(ctx, d), door, { territory: 0, adjacent: true, limit: 15_000 })
        if (found.ok) d.path = found.path
        else {
          // Stranded far from home: drop cargo safely at current tile with owner preserved.
          if (d.cargo) {
            const owner = d.cargoOwner ?? d.owner
            const left = dropToGround(ctx, owner, tileOf(ctx, d), d.cargo, 1)
            if (left === 0) { undelivered(ctx, d, d.cargo); d.cargo = null; delete d.cargoOwner }
          }
          d.leg = 'idle'
        }
      }
    }
  }
}
